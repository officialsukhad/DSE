import type { ParentContactView } from "@/contracts/tickets";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { seeParentContact } from "@/server/support/managed-tickets";

/** The parent's name and phone, for whoever has taken the ticket. It is a write, because every look is recorded. */
export const POST = apiRoute("POST /api/v1/managed-tickets/[id]/parent-contact", async (request) => {
  const session = await requirePermission(request, "ticket.reply");
  readIdempotencyKey(request);
  return reply((await seeParentContact(session, pathId(request, 1))) satisfies ParentContactView, { session });
});
