import { aiDraftsQuerySchema, askDraftRequestSchema, type AiDraft, type aiDraftsResponseSchema } from "@/contracts/assistant";
import { askDraft, listDrafts } from "@/server/ai/drafts";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/ai-drafts", async (request) => {
  const session = await requirePermission(request, "aiDraft.create");
  const query = readQuery(request, aiDraftsQuerySchema);
  return reply((await listDrafts(session, query)) satisfies z.infer<typeof aiDraftsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/ai-drafts", async (request) => {
  const session = await requirePermission(request, "aiDraft.create");
  const body = await readBody(request, askDraftRequestSchema);
  return reply((await askDraft(session, body)) satisfies AiDraft, { status: 201, session });
});
