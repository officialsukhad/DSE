import type { AiDraft } from "@/contracts/assistant";
import { deleteDraft, readDraft } from "@/server/ai/drafts";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/ai-drafts/[id]", async (request) => {
  const session = await requirePermission(request, "aiDraft.create");
  return reply((await readDraft(session, pathId(request))) satisfies AiDraft, { session });
});

export const DELETE = apiRoute("DELETE /api/v1/ai-drafts/[id]", async (request) => {
  const session = await requirePermission(request, "aiDraft.create");
  await deleteDraft(session, pathId(request));
  return reply(null, { session });
});
