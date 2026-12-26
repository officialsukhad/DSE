import { localeQuerySchema } from "@/contracts/catalogue";
import type { Order } from "@/contracts/commerce";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { readOrder } from "@/server/commerce/orders";
import { withdrawRefund } from "@/server/commerce/refunds";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** The student changes their mind before it is approved for good. Withdrawing again changes nothing. */
export const POST = apiRoute("POST /api/v1/orders/[orderId]/refunds/[refundId]/withdraw", async (request) => {
  const session = await requireStudent(request);
  readIdempotencyKey(request);
  const { locale } = readQuery(request, localeQuerySchema);
  const orderId = pathId(request, 3);
  await withdrawRefund(session, orderId, pathId(request, 1));
  return reply((await readOrder(session, orderId, locale)) satisfies Order, { session });
});
