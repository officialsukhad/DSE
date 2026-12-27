import { saveTemplateRequestSchema, type ReplyTemplate } from "@/contracts/support-desk";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveTemplate } from "@/server/support/cases";

export const PUT = apiRoute("PUT /api/v1/reply-templates/[id]", async (request) => {
  const session = await requirePermission(request, "ticket.reply");
  const body = await readBody(request, saveTemplateRequestSchema);
  return reply((await saveTemplate(session, pathId(request), body)) satisfies ReplyTemplate, { session });
});
