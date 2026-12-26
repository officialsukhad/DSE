import type { z } from "zod";
import { couponsQuerySchema, createCouponRequestSchema, type Coupon, type couponsResponseSchema } from "@/contracts/commerce-staff";
import { createCoupon, listCoupons } from "@/server/commerce/coupons";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

/** Every coupon, newest first. */
export const GET = apiRoute("GET /api/v1/coupons", async (request) => {
  const session = await requirePermission(request, "coupon.manage");
  const query = readQuery(request, couponsQuerySchema);
  return reply((await listCoupons(session, query)) satisfies z.infer<typeof couponsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/coupons", async (request) => {
  const session = await requirePermission(request, "coupon.manage");
  const key = readIdempotencyKey(request);
  const coupon = await createCoupon(session, await readBody(request, createCouponRequestSchema), key);
  return reply(coupon satisfies Coupon, { status: 201, session });
});
