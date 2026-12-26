import { localeQuerySchema } from "@/contracts/catalogue";
import type { PublicPage } from "@/contracts/site-content";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { readRefundTerms } from "@/server/commerce/orders";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** The refund terms that one of the student's own orders was made under. */
export const GET = apiRoute("GET /api/v1/orders/[orderId]/refund-terms", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readRefundTerms(session, pathId(request, 1), locale)) satisfies PublicPage, { session });
});
