import { auditQuerySchema, type auditResponseSchema } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readAuditLog } from "@/server/operations/site";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/audit-log", async (request) => {
  const session = await requirePermission(request, "audit.view");
  const query = readQuery(request, auditQuerySchema);
  return reply((await readAuditLog(session, query)) satisfies z.infer<typeof auditResponseSchema>, { session });
});
