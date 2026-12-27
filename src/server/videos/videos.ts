import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type {
  courseItemsQuerySchema,
  createVideoRequestSchema,
  ManagedVideo,
  managedVideosResponseSchema,
  saveVideoRequestSchema,
  videoActionRequestSchema,
  VideoPreview,
  videoUploadResponseSchema,
} from "../../contracts/materials";
import { jobsDatabase } from "../database/access";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { readRaw } from "../http/read-body";
import type { Session } from "../identity/session";
import { requireOwnCourse } from "../learning/items";
import { log } from "../log";
import type { PublishingTransaction } from "../publishing/as-staff";
import { once } from "../publishing/once";
import { videoCompany, type Cue, type VideoCompany, type VideoLanguage } from "./company";
import { receiveSimulatedVideo } from "./simulated";
import { readVtt } from "./vtt";

/** A tutor's videos. The database decides whose they are, and only the company says that one is ready. */

/** Our server asks the company about one video at most this often. */
const askSeconds = 30;
/** What one job sends at most. The next one goes on. */
const mostCaptions = 20;

export const canUploadVideos = (): boolean => videoCompany() !== null;

export function requireCompany(): VideoCompany {
  const company = videoCompany();
  if (!company) throw new ApiError("FEATURE_UNAVAILABLE");
  return company;
}

/** Anything the company does not do is a problem of the provider, which passes. */
async function asked<Result>(work: Promise<Result>): Promise<Result> {
  try {
    return await work;
  } catch (error) {
    throw new ApiError("PROVIDER_UNAVAILABLE", { cause: error });
  }
}

type VideoRow = Omit<ManagedVideo, "durationSeconds" | "updatedAt"> & { readonly seconds: number | null; readonly updatedAt: Date };

const toVideo = ({ id, courseId, version, title, state, seconds, chapters, captions, archived, updatedAt }: VideoRow): ManagedVideo => ({
  id,
  courseId,
  version,
  title,
  state,
  durationSeconds: seconds,
  chapters,
  captions,
  archived,
  updatedAt: updatedAt.toISOString(),
});

async function findVideo(transaction: PublishingTransaction, id: string): Promise<ManagedVideo> {
  const { rows } = await sql<VideoRow>`select * from app.managed_videos where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toVideo(rows[0]);
}

export function listVideos(
  session: Session,
  { courseId, archived, cursor, limit }: z.infer<typeof courseItemsQuerySchema>,
): Promise<z.infer<typeof managedVideosResponseSchema>> {
  const cursors = pageCursors("videos", courseId, archived);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    await requireOwnCourse(transaction, courseId);
    const { rows } = await sql<VideoRow>`
      select * from app.managed_videos
      where course_id = ${courseId} and archived = ${archived}
        and ${after ? sql`(updated_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by updated_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ updatedAt, id }) => ({ value: updatedAt.getTime(), id }), toVideo);
  });
}

type WithUpload = z.infer<typeof videoUploadResponseSchema>;

export async function createVideo(session: Session, request: z.infer<typeof createVideoRequestSchema>, key: string): Promise<WithUpload> {
  const company = requireCompany();
  const { courseId, title, type, bytes } = request;
  const id = await asSignedIn(session, (transaction) =>
    once(transaction, { personId: session.personId, kind: "videos.create", key, body: request }, async () => {
      const { rows } = await sql<{ id: string }>`
        select app.create_video(${courseId}, ${JSON.stringify(title)}::jsonb, ${type}, ${bytes}, ${company.name}) as id
      `.execute(transaction);
      return rows[0]!.id;
    }),
  );
  return startUpload(session, id);
}

interface UploadNeeds {
  readonly type: string;
  readonly bytes: number;
  readonly reference: string | null;
  readonly oldReference: string | null;
}

async function uploadNeeds(session: Session, id: string, company: VideoCompany): Promise<UploadNeeds> {
  const { rows } = await asSignedIn(session, (transaction) =>
    sql<{ needs: UploadNeeds }>`select app.video_to_upload(${id}, ${company.name}) as needs`.execute(transaction),
  );
  return rows[0]!.needs;
}

/** Also after an upload that broke off or failed. After a failure the company makes a new video. */
export async function startUpload(session: Session, id: string): Promise<WithUpload> {
  const company = requireCompany();
  const { type, reference: known, oldReference } = await uploadNeeds(session, id, company);
  let reference = known;
  if (!reference) {
    const created = await asked(company.create(id));
    const { rows } = await asSignedIn(session, (transaction) =>
      sql<{ name: string }>`select app.name_video(${id}, ${company.name}, ${oldReference}, ${created}) as name`.execute(transaction),
    );
    reference = rows[0]!.name;
    const unneeded = reference === created ? oldReference : created;
    if (unneeded) await company.remove(unneeded).catch((error: unknown) => log("warn", "video.removeFailed", {}, error));
  }
  const video = await asSignedIn(session, (transaction) => findVideo(transaction, id));
  return { video, upload: company.uploadTo({ videoId: id, reference, type }) };
}

/** Takes the file in place of the video company. Only the made-up one has this address. */
export async function receiveVideo(session: Session, id: string, request: Request): Promise<void> {
  const company = videoCompany();
  if (company?.name !== "simulated") throw new ApiError("NOT_FOUND");
  const { reference, bytes } = await uploadNeeds(session, id, company);
  if (!reference) throw new ApiError("CONFLICT");
  await receiveSimulatedVideo(reference, request.body, bytes);
}

/** Asks the company first when the video is not final, but the reply never fails because of it. */
export async function readVideo(session: Session, id: string): Promise<ManagedVideo> {
  const company = videoCompany();
  if (company) {
    const { rows } = await asSignedIn(session, (transaction) =>
      sql<{ reference: string | null }>`
        select app.ask_about_video(${id}, ${company.name}, ${`${askSeconds} seconds`}::interval) as reference
      `.execute(transaction),
    );
    const reference = rows[0]!.reference;
    if (reference) await askCompany(company, reference).catch((error: unknown) => log("warn", "video.askFailed", {}, error));
  }
  return asSignedIn(session, (transaction) => findVideo(transaction, id));
}

/** The only way that a video becomes ready: by the company's own answer. */
async function askCompany(company: VideoCompany, reference: string): Promise<void> {
  const report = await company.find(reference);
  if (!report) return log("warn", "video.unknownToCompany");
  const { rows } = await sql<{ outcome: "applied" | "same" | "unknown" | "changed" }>`
    select app.apply_video_report(${company.name}, ${reference}, ${report.state}, ${report.seconds}) as outcome
  `.execute(jobsDatabase());
  // Somebody replaced a file that was approved. A person has to look.
  if (rows[0]!.outcome === "changed") log("error", "video.changedAfterReady");
}

/** The entrance for the company's messages. */
export async function receiveVideoMessage(request: Request): Promise<void> {
  const company = videoCompany();
  // Then nobody can have signed it.
  if (!company) throw new ApiError("ACTION_FORBIDDEN");
  const reference = company.readMessage(request.headers, await readRaw(request, 16 * 1024));
  if (reference) await asked(askCompany(company, reference));
}

export function saveVideo(session: Session, id: string, { version, title, chapters }: z.infer<typeof saveVideoRequestSchema>): Promise<ManagedVideo> {
  return asSignedIn(session, async (transaction) => {
    await sql`select app.save_video(${id}, ${version}, ${JSON.stringify(title)}::jsonb, ${JSON.stringify(chapters)}::jsonb)`.execute(transaction);
    return findVideo(transaction, id);
  });
}

export function actOnVideo(session: Session, id: string, request: z.infer<typeof videoActionRequestSchema>, key: string): Promise<ManagedVideo> {
  return asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "videos.act", key, body: [id, request] }, async () => {
      await sql`select app.act_on_video(${id}, ${request.action}, ${request.version})`.execute(transaction);
      return id;
    });
    return findVideo(transaction, id);
  });
}

/** Null removes them. The company gets them only once students may see them. */
export function saveCaptions(session: Session, id: string, language: VideoLanguage, file: string | null): Promise<ManagedVideo> {
  const cues = file === null ? null : readVtt(file);
  if (file !== null && !cues) throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "vtt", code: "INVALID_FORMAT" }] });
  return asSignedIn(session, async (transaction) => {
    await sql`select app.save_captions(${id}, ${language}, ${cues && JSON.stringify(cues)}::jsonb)`.execute(transaction);
    return findVideo(transaction, id);
  });
}

export type Captions = Partial<Record<VideoLanguage, Cue[]>>;

export const toTranscripts = (captions: Captions): VideoPreview["transcripts"] =>
  (["en", "zh-HK"] as const).flatMap((language) => (captions[language] ? [{ language, cues: captions[language] }] : []));

/** How long an address of the player works: the length of the video and half an hour, but at least an hour. */
const playerSeconds = (seconds: number) => Math.max(60 * 60, seconds + 30 * 60);

/** A player for one ready video. Whoever calls this has checked access in the database a moment ago. */
export function playerFor(video: { readonly company: string; readonly reference: string; readonly seconds: number }): Pick<VideoPreview, "player" | "asksAgainAt"> {
  const company = requireCompany();
  // Made with another company, so this server cannot play it.
  if (company.name !== video.company) throw new ApiError("FEATURE_UNAVAILABLE");
  const endsAt = new Date(Date.now() + playerSeconds(video.seconds) * 1000);
  return { player: company.player(video.reference, endsAt), asksAgainAt: new Date(endsAt.getTime() - 60_000).toISOString() };
}

export async function previewVideo(session: Session, id: string): Promise<VideoPreview> {
  const { rows } = await asSignedIn(session, (transaction) =>
    sql<{ video: { company: string; reference: string; seconds: number; captions: Captions } }>`
      select app.video_to_preview(${id}) as video
    `.execute(transaction),
  );
  const { captions, ...video } = rows[0]!.video;
  return { ...playerFor(video), transcripts: toTranscripts(captions) };
}

/** Gives the company the captions of the course versions that students see now. */
export async function sendCaptions(): Promise<void> {
  const company = videoCompany();
  if (!company) return;
  const database = jobsDatabase();
  const { rows } = await sql<{ videoId: string; reference: string; language: VideoLanguage; cues: Cue[] | null }>`
    select * from app.captions_to_send(${company.name}, ${mostCaptions}, '5 minutes')
  `.execute(database);
  for (const { videoId, reference, language, cues } of rows) {
    try {
      await company.setCaptions(reference, language, cues);
    } catch (error) {
      // It is tried again after the others, and never holds them up.
      log("error", "video.captionsFailed", {}, error);
      continue;
    }
    await sql`select app.captions_sent(${videoId}, ${language}, ${cues && JSON.stringify(cues)}::jsonb)`.execute(database);
  }
}
