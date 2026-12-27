import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { Playback, progressRequestSchema, progressResponseSchema, startPlaybackRequestSchema } from "../../contracts/learning";
import { asSignedIn } from "../database/signed-in";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";
import { playerFor, requireCompany, toTranscripts, type Captions } from "../videos/videos";
import { resumeAt } from "./lessons";

/** How many videos one student plays at the same time, and how long a quiet one still counts. Nobody has confirmed these. */
const mostAtOnce = 2;
const quietSeconds = 60;

interface Details {
  readonly company: string;
  readonly reference: string;
  readonly seconds: number;
  readonly captions: Captions;
  readonly resumeAt: number;
}

/** When the student presses play. The address of the player works for a limited time, so access is asked again before then. */
export async function startPlayback(
  session: Session,
  { courseId, lessonId, replaces }: z.infer<typeof startPlaybackRequestSchema> & { readonly courseId: string; readonly lessonId: string },
  key: string,
): Promise<Playback> {
  requireCompany();
  const { playbackId, details } = await asSignedIn(session, async (transaction) => {
    const id = await once(
      transaction,
      { personId: session.personId, kind: "playbacks.start", key, body: [courseId, lessonId, replaces] },
      async () => {
        const { rows } = await sql<{ id: string }>`
          select app.start_playback(${courseId}, ${lessonId}, ${replaces}, ${mostAtOnce}, ${`${quietSeconds} seconds`}::interval) as id
        `.execute(transaction);
        return rows[0]!.id;
      },
    );
    const { rows } = await sql<{ details: Details }>`select app.playback_details(${id}) as details`.execute(transaction);
    return { playbackId: id, details: rows[0]!.details };
  });
  const { captions, seconds } = details;
  return { playbackId, ...playerFor(details), resumeAt: resumeAt(details.resumeAt, seconds), transcripts: toTranscripts(captions) };
}

export async function reportPlayback(
  session: Session,
  id: string,
  { sequence, positionSeconds, watched }: z.infer<typeof progressRequestSchema>,
): Promise<z.infer<typeof progressResponseSchema>> {
  const { rows } = await asSignedIn(session, (transaction) =>
    sql<{ progress: z.infer<typeof progressResponseSchema> }>`
      select app.report_playback(${id}, ${sequence}, ${positionSeconds}, ${JSON.stringify(watched)}::jsonb) as progress
    `.execute(transaction),
  );
  return rows[0]!.progress;
}
