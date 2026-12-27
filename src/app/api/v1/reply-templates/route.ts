import { pageQuerySchema } from "@/contracts/api";
import { createTemplateRequestSchema, type ReplyTemplate, type replyTemplatesResponseSchema } from "@/contracts/support-desk";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { createTemplate, listTemplates } from "@/server/support/cases";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/reply-templates", async (request) => {
  const session = await requirePermission(request, "ticket.reply");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listTemplates(session, query)) satisfies z.infer<typeof replyTemplatesResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/reply-templates", async (request) => {
  const session = await requirePermission(request, "ticket.reply");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createTemplateRequestSchema);
  return reply((await createTemplate(session, body, key)) satisfies ReplyTemplate, { status: 201, session });
});
