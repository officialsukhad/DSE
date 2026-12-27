import type { AssistantOptions } from "@/contracts/assistant";
import { readAssistantOptions } from "@/server/ai/tutor";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/assistant-options", async (request) => {
  const session = await requireReady(request);
  return reply((await readAssistantOptions(session)) satisfies AssistantOptions, { session });
});
