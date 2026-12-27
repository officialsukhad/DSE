import type { PermissionTable } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readPermissionTable } from "@/server/operations/site";

export const GET = apiRoute("GET /api/v1/permission-table", async (request) => {
  const session = await requirePermission(request, "role.grant");
  return reply((await readPermissionTable()) satisfies PermissionTable, { session });
});
