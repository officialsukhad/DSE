import { type PlaceQuote, placeQuoteRequestSchema } from "@/contracts/group-orders";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { quotePlaces } from "@/server/finance/group-orders";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

export const POST = apiRoute("POST /api/v1/place-quotes", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, placeQuoteRequestSchema);
  return reply((await quotePlaces(session, body)) satisfies PlaceQuote, { session });
});
