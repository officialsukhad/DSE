import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { FileRecord, newFileRequestSchema, newFileResponseSchema } from "../../contracts/materials";
import { jobsDatabase } from "../database/access";
import { asSignedIn } from "../database/signed-in";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";
import { hasStaffHelp } from "../staff-help";
import { fileChecker } from "./checker";
import { contentProblem } from "./content-type";
import { receiveLocally } from "./local-storage";
import { cleanPicture } from "./picture";
import { fileStorage, readAll, type ByteRange, type FileStorage, type Place } from "./storage";

/** Longer than any check takes. Afterwards another request may take over, because the first was cut short. */
const checkMinutes = 2;
/** Nobody finished or used it for this long. */
const unusedDays = 7;
/** What one job removes at most. The next one goes on. */
const mostRemoved = 50;

/** The database's limit on a request's work is short, so everything about bytes happens outside a transaction. */
interface FoundFile {
  readonly file: FileRecord;
  readonly place: string | null;
  readonly canDownload: boolean;
}

const incoming = (id: string): Place => `incoming/${id}`;
const kept = (place: string): Place => `kept/${place}`;

export const canUploadFiles = (): boolean => fileStorage() !== null && fileChecker() !== null;

/** Both, or nothing. A file that nobody can check is not taken. */
function whatFilesNeed() {
  const storage = fileStorage();
  const checker = fileChecker();
  if (!storage || !checker) throw new ApiError("FEATURE_UNAVAILABLE");
  return { storage, checker };
}

async function findFile(session: Session, id: string): Promise<FoundFile> {
  const found = await asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ found: FoundFile | null }>`select app.find_file(${id}) as found`.execute(transaction);
    return rows[0]!.found;
  });
  if (!found) throw new ApiError("NOT_FOUND");
  return found;
}

/** For whoever may read its content. */
export const readFile = async (session: Session, id: string): Promise<FileRecord> => (await findFile(session, id)).file;

export async function startFile(
  session: Session,
  request: z.infer<typeof newFileRequestSchema>,
  key: string,
): Promise<z.infer<typeof newFileResponseSchema>> {
  const { storage } = whatFilesNeed();
  const { purpose, name, type, bytes } = request;
  const id = await asSignedIn(session, (transaction) =>
    once(transaction, { personId: session.personId, kind: "files.start", key, body: request }, async () => {
      const { rows } = await sql<{ id: string }>`
        select app.start_file(${purpose}, ${name}, ${type}, ${bytes}, ${hasStaffHelp()}) as id
      `.execute(transaction);
      return rows[0]!.id;
    }),
  );
  return { file: await readFile(session, id), upload: storage.uploadTo(incoming(id), { type, bytes }) };
}

/** Takes the bytes in place of the real storage. Only the local folder has this address. */
export async function receiveBytes(session: Session, id: string, request: Request): Promise<void> {
  if (!readEnv(process.env).LOCAL_FILES_DIR) throw new ApiError("NOT_FOUND");
  const { file } = await findFile(session, id);
  if (file.state !== "waiting") throw new ApiError("CONFLICT");
  await receiveLocally(incoming(id), request.body, file.bytes);
}

/**
 * Checks what was sent. The checked copy is a new one that no address ever wrote to, so it cannot be swapped afterwards.
 * A repeated request gives the file as it is.
 */
export async function completeFile(session: Session, id: string): Promise<FileRecord> {
  const { storage, checker } = whatFilesNeed();
  const { file } = await findFile(session, id);
  if (file.state === "ready" || file.state === "refused") return file;
  const size = await storage.sizeOf(incoming(id));
  // Another request may have checked and moved them since the file was read. It removes them only after its end is saved.
  if (size === null && (await readFile(session, id)).state === "waiting") throw new ApiError("CONFLICT");
  const taken = await asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ taken: { place: string; oldPlace: string | null } | null }>`
      select app.take_file(${id}, ${`${checkMinutes} minutes`}::interval) as taken
    `.execute(transaction);
    return rows[0]!.taken;
  });
  if (!taken) return readFile(session, id);
  const end = (state: "ready" | "refused" | "waiting", because: FileRecord["refusedBecause"] = null) =>
    asSignedIn(session, async (transaction) => {
      const { rows } = await sql<{ ended: boolean }>`
        select app.end_file_check(${id}, ${taken.place}, ${state}, ${because}) as ended
      `.execute(transaction);
      return rows[0]!.ended;
    });
  const place = kept(taken.place);
  try {
    if (taken.oldPlace) await storage.remove(kept(taken.oldPlace));
    const problem = await problemOf(storage, checker, incoming(id), place, file, size);
    const ended = await end(problem ? "refused" : "ready", problem);
    if (problem || !ended) await storage.remove(place);
  } catch (error) {
    await end("waiting");
    await storage.remove(place).catch(() => undefined);
    throw new ApiError("PROVIDER_UNAVAILABLE", { cause: error });
  }
  // The clean-up finds it later if this fails.
  await storage.remove(incoming(id)).catch(() => undefined);
  return readFile(session, id);
}

async function problemOf(
  storage: FileStorage,
  checker: NonNullable<ReturnType<typeof fileChecker>>,
  from: Place,
  to: Place,
  { type, bytes }: FileRecord,
  size: number | null,
): Promise<FileRecord["refusedBecause"]> {
  if (size === null) return "unreadable";
  if (size > bytes) return "tooLarge";
  if (size < bytes) return "unreadable";
  if (type.startsWith("image/")) {
    const problem = await contentProblem(storage, from, { type, bytes });
    if (problem) return problem;
    const picture = await readAll(await storage.read(from));
    if (picture.length !== bytes || !cleanPicture(picture, type)) return "unreadable";
    await storage.write(to, new Uint8Array(picture), type);
  } else {
    await storage.copy(from, to);
  }
  // The original could have changed since its size was read.
  if ((await storage.sizeOf(to)) !== bytes) return "unreadable";
  return (await contentProblem(storage, to, { type, bytes })) ?? ((await checker.isHarmful(await storage.read(to))) ? "unsafe" : null);
}

/** All of a small file, for the server's own work. */
export async function readWhole(session: Session, id: string): Promise<Uint8Array> {
  const { place } = await findFile(session, id);
  const storage = fileStorage();
  if (!place || !storage) throw new ApiError(place ? "FEATURE_UNAVAILABLE" : "NOT_FOUND");
  return new Uint8Array(await new Response(await storage.read(kept(place))).arrayBuffer());
}

/** The bytes of a checked file, for a job that got its place from the database. */
export function openKept(place: string): Promise<ReadableStream<Uint8Array>> {
  const storage = fileStorage();
  if (!storage) throw new ApiError("FEATURE_UNAVAILABLE");
  return storage.read(kept(place));
}

/** The same of a person's own file, for the server's own work. */
export async function openFile(session: Session, id: string): Promise<ReadableStream<Uint8Array>> {
  const { place } = await findFile(session, id);
  if (!place) throw new ApiError("NOT_FOUND");
  return openKept(place);
}

/** The bytes of a ready file, whole or one part of them. */
export async function readContent(session: Session, id: string, request: Request): Promise<Response> {
  const { file, place, canDownload } = await findFile(session, id);
  if (!place) throw new ApiError("NOT_FOUND");
  const isDownload = new URL(request.url).searchParams.get("download") === "1";
  if (isDownload && !canDownload) throw new ApiError("ACTION_FORBIDDEN");
  const storage = fileStorage();
  if (!storage) throw new ApiError("FEATURE_UNAVAILABLE");
  const headers = new Headers({
    "Content-Type": file.type,
    "Content-Disposition": disposition(isDownload || file.type === "text/csv", file.name),
    "Cache-Control": "private, no-store",
    "Accept-Ranges": "bytes",
    // It must never be read as a page, or used by another site.
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  return contentResponse(storage, kept(place), file.bytes, headers, request);
}

/** Answers `Range` for one part. Several at once are allowed to be answered with everything. */
export async function contentResponse(storage: FileStorage, place: Place, bytes: number, headers: Headers, request: Request): Promise<Response> {
  const range = rangeOf(request.headers.get("Range"), bytes);
  if (range === "unsatisfiable") {
    headers.set("Content-Range", `bytes */${bytes}`);
    return new Response(null, { status: 416, headers });
  }
  const body = await storage.read(place, range ?? undefined);
  headers.set("Content-Length", String(range ? range.to - range.from + 1 : bytes));
  if (range) headers.set("Content-Range", `bytes ${range.from}-${range.to}/${bytes}`);
  return new Response(body, { status: range ? 206 : 200, headers });
}

export function rangeOf(header: string | null, bytes: number): ByteRange | "unsatisfiable" | null {
  const [, first = "", last = ""] = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header ?? "") ?? [];
  if (!first && !last) return null;
  const from = first ? Number(first) : Math.max(0, bytes - Number(last));
  const to = first && last ? Math.min(Number(last), bytes - 1) : bytes - 1;
  if (first && last && Number(last) < from) return null;
  return from > to ? "unsatisfiable" : { from, to };
}

/** The name in its own letters, and in plain ones for old browsers. */
export function disposition(isAttachment: boolean, name: string): string {
  const plain = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const encoded = encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${isAttachment ? "attachment" : "inline"}; filename="${plain}"; filename*=UTF-8''${encoded}`;
}

/** Removes what nobody finished or used. The bytes go first, so that a record is never lost before them. */
export async function removeUnusedFiles(): Promise<void> {
  const storage = fileStorage();
  if (!storage) return;
  const database = jobsDatabase();
  const { rows } = await sql<{ id: string; place: string | null }>`
    select * from app.take_unused_files(${`${unusedDays} days`}::interval, ${mostRemoved})
  `.execute(database);
  for (const { id, place } of rows) {
    await storage.remove(incoming(id));
    if (place) await storage.remove(kept(place));
    await sql`select app.forget_file(${id})`.execute(database);
  }
}
