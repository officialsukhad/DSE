import { saveAnswerRequestSchema, type SavedAnswer } from "@/contracts/assessment";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { saveAnswer } from "@/server/learning/attempts";

export const PUT = apiRoute("PUT /api/v1/attempts/[id]/answers/[partId]", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, saveAnswerRequestSchema, { maximumBytes: 128 * 1024 });
  const saved = await saveAnswer(session, { ...body, attemptId: pathId(request, 2), partId: pathId(request) });
  return reply(saved satisfies SavedAnswer, { session });
});
