import { studySessionRequestSchema } from "@/contracts/planner";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { saveStudySession } from "@/server/planning/plan";

export const POST = apiRoute("POST /api/v1/study-sessions", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, studySessionRequestSchema);
  await saveStudySession(session, body, key);
  return reply(null, { session });
});
