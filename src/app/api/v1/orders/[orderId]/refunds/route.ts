import { localeQuerySchema } from "@/contracts/catalogue";
import { askRefundRequestSchema, type Order } from "@/contracts/commerce";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { readOrder } from "@/server/commerce/orders";
import { askRefund } from "@/server/commerce/refunds";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { limitUses } from "@/server/limits/attempts";
import { refundsAsked } from "@/server/limits/limits";

/** Asks for one or more whole courses back. Finance decides. */
export const POST = apiRoute("POST /api/v1/orders/[orderId]/refunds", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const { locale } = readQuery(request, localeQuerySchema);
  const orderId = pathId(request, 1);
  const body = await readBody(request, askRefundRequestSchema);
  await limitUses(refundsAsked(session.personId), () => askRefund(session, orderId, body, key));
  return reply((await readOrder(session, orderId, locale)) satisfies Order, { status: 201, session });
});
