import { localeQuerySchema } from "@/contracts/catalogue";
import type { Order } from "@/contracts/commerce";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { readOrder } from "@/server/commerce/orders";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** One of the student's own orders. Someone else's cannot be found. */
export const GET = apiRoute("GET /api/v1/orders/[orderId]", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readOrder(session, pathId(request), locale)) satisfies Order, { session });
});
