import { keepDraftRequestSchema, type AiDraft } from "@/contracts/assistant";
import { keepDraft } from "@/server/ai/drafts";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/ai-drafts/[id]/keep", async (request) => {
  const session = await requirePermission(request, "aiDraft.create");
  const body = await readBody(request, keepDraftRequestSchema);
  return reply((await keepDraft(session, pathId(request, 1), body)) satisfies AiDraft, { session });
});
