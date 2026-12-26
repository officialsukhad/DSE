import { setStaffWorkspacesRequestSchema, type StaffMember } from "@/contracts/staff";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { setStaffWorkspaces } from "@/server/identity/staff";

/** Changes or removes someone's staff access. */
export const PUT = apiRoute("PUT /api/v1/admin/staff/[id]/workspaces", async (request) => {
  const session = await requirePermission(request, "role.grant");
  const id = new URL(request.url).pathname.split("/").at(-2)!;
  const member = await setStaffWorkspaces(session, id, await readBody(request, setStaffWorkspacesRequestSchema));
  return reply(member satisfies StaffMember, { session });
});
