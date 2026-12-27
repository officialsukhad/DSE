import { rateMessageRequestSchema } from "@/contracts/assistant";
import { rateAnswer } from "@/server/ai/tutor";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

export const PUT = apiRoute("PUT /api/v1/ai-messages/[id]/rating", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, rateMessageRequestSchema);
  await rateAnswer(session, pathId(request, 1), body);
  return reply(null, { session });
});
