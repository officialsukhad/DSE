import { localeQuerySchema } from "@/contracts/catalogue";
import { couponRequestSchema, type Cart } from "@/contracts/commerce";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { saveCoupon } from "@/server/commerce/cart";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { limitUses } from "@/server/limits/attempts";
import { couponsTried } from "@/server/limits/limits";

/** Tries a code. The cart in the reply says whether it works. */
export const PUT = apiRoute("PUT /api/v1/cart/coupon", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  const { code } = await readBody(request, couponRequestSchema);
  const cart = await limitUses(couponsTried(session.personId), () => saveCoupon(session, code, locale));
  return reply(cart satisfies Cart, { session });
});

export const DELETE = apiRoute("DELETE /api/v1/cart/coupon", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await saveCoupon(session, null, locale)) satisfies Cart, { session });
});
