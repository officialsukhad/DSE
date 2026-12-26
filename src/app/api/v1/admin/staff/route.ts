import { pageQuerySchema } from "@/contracts/api";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listStaff } from "@/server/identity/staff";

/** Staff and open invitations, newest first. */
export const GET = apiRoute("GET /api/v1/admin/staff", async (request) => {
  const session = await requirePermission(request, "role.grant");
  return reply(await listStaff(session, readQuery(request, pageQuerySchema)), { session });
});
