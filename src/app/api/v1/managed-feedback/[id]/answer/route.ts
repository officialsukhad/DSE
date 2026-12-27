import { localeQuerySchema } from "@/contracts/catalogue";
import { answerFeedbackRequestSchema, type ManagedFeedback } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { answerFeedback } from "@/server/operations/feedback";

export const POST = apiRoute("POST /api/v1/managed-feedback/[id]/answer", async (request) => {
  const session = await requirePermission(request, "feedback.answer", "course.create");
  const key = readIdempotencyKey(request);
  const query = readQuery(request, localeQuerySchema);
  const body = await readBody(request, answerFeedbackRequestSchema);
  return reply((await answerFeedback(session, pathId(request, 1), body, key, query.locale)) satisfies ManagedFeedback, { session });
});
