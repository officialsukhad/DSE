import { ticketFeedbackSchema } from "@/contracts/support-desk";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { rateTicket } from "@/server/support/cases";

export const PUT = apiRoute("PUT /api/v1/tickets/[id]/feedback", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, ticketFeedbackSchema);
  await rateTicket(session, pathId(request, 1), body);
  return reply(null, { session });
});
