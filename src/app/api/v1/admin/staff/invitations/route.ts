import { inviteStaffRequestSchema } from "@/contracts/staff";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { inviteStaff } from "@/server/identity/staff";

/** Invites a new member of staff, or gives access to an existing account once that is confirmed. */
export const POST = apiRoute("POST /api/v1/admin/staff/invitations", async (request) => {
  const session = await requirePermission(request, "role.grant");
  const key = readIdempotencyKey(request);
  return reply(await inviteStaff(session, await readBody(request, inviteStaffRequestSchema), key), { session });
});
