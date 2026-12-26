import { saveCouponRequestSchema, type Coupon } from "@/contracts/commerce-staff";
import { saveCoupon } from "@/server/commerce/coupons";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

/** Changes a coupon from now on. Orders already made keep their price. */
export const PUT = apiRoute("PUT /api/v1/coupons/[id]", async (request) => {
  const session = await requirePermission(request, "coupon.manage");
  const coupon = await saveCoupon(session, pathId(request), await readBody(request, saveCouponRequestSchema));
  return reply(coupon satisfies Coupon, { session });
});
