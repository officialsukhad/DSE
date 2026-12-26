import { startPlaybackRequestSchema, type Playback } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { startPlayback } from "@/server/learning/playback";
import { limitUses } from "@/server/limits/attempts";
import { playbacksStarted } from "@/server/limits/limits";

export const POST = apiRoute("POST /api/v1/my-courses/[courseId]/lessons/[lessonId]/playback", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const { replaces } = await readBody(request, startPlaybackRequestSchema);
  const wanted = { courseId: pathId(request, 3), lessonId: pathId(request, 1), replaces };
  const playback = await limitUses(playbacksStarted(session.personId), () => startPlayback(session, wanted, key));
  return reply(playback satisfies Playback, { status: 201, session });
});
