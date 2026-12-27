import type { Conversation } from "@/contracts/assistant";
import { localeQuerySchema } from "@/contracts/catalogue";
import { deleteConversation, readConversation } from "@/server/ai/tutor";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

export const GET = apiRoute("GET /api/v1/ai-conversations/[id]", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, localeQuerySchema);
  return reply((await readConversation(session, pathId(request), query.locale)) satisfies Conversation, { session });
});

export const DELETE = apiRoute("DELETE /api/v1/ai-conversations/[id]", async (request) => {
  const session = await requireStudent(request);
  await deleteConversation(session, pathId(request));
  return reply(null, { session });
});
