import type { Ticket } from "@/contracts/tickets";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { readTicket } from "@/server/support/tickets";

export const GET = apiRoute("GET /api/v1/tickets/[id]", async (request) => {
  const session = await requireStudent(request);
  return reply((await readTicket(session, pathId(request))) satisfies Ticket, { session });
});
