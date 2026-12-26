import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { withdrawInvitation } from "@/server/identity/staff";

/** Withdraws an open invitation. */
export const DELETE = apiRoute("DELETE /api/v1/admin/staff/invitations/[id]", async (request) => {
  const session = await requirePermission(request, "role.grant");
  await withdrawInvitation(session, new URL(request.url).pathname.split("/").at(-1)!);
  return reply(null, { session });
});
