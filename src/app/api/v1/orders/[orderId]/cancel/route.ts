import { localeQuerySchema } from "@/contracts/catalogue";
import type { Order } from "@/contracts/commerce";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { cancelOrder } from "@/server/commerce/checkout";
import { readOrder } from "@/server/commerce/orders";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** Gives the places back. Cancelling again changes nothing. */
export const POST = apiRoute("POST /api/v1/orders/[orderId]/cancel", async (request) => {
  const session = await requireStudent(request);
  readIdempotencyKey(request);
  const { locale } = readQuery(request, localeQuerySchema);
  const orderId = pathId(request, 1);
  await cancelOrder(session, orderId);
  return reply((await readOrder(session, orderId, locale)) satisfies Order, { session });
});
