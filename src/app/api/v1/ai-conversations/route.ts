import { conversationsQuerySchema, startConversationRequestSchema, type Conversation, type conversationsResponseSchema } from "@/contracts/assistant";
import { listConversations, startConversation } from "@/server/ai/tutor";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/ai-conversations", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, conversationsQuerySchema);
  return reply((await listConversations(session, query)) satisfies z.infer<typeof conversationsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/ai-conversations", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, startConversationRequestSchema);
  return reply((await startConversation(session, body)) satisfies Conversation, { status: 201, session });
});
