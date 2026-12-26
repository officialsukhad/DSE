import type { Ticket } from "@/contracts/tickets";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { closeTicket } from "@/server/support/tickets";

export const POST = apiRoute("POST /api/v1/tickets/[id]/close", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  return reply((await closeTicket(session, pathId(request, 1), key)) satisfies Ticket, { session });
});
