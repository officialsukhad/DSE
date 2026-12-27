import { savePlanOfferRequestSchema, type SubscriptionPlan } from "@/contracts/finance";
import { savePlan } from "@/server/finance/offers";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/managed-plans/[id]", async (request) => {
  const session = await requirePermission(request, "subscription.manage");
  const body = await readBody(request, savePlanOfferRequestSchema);
  return reply((await savePlan(session, pathId(request), body)) satisfies SubscriptionPlan, { session });
});
