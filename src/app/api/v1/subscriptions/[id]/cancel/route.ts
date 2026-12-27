import { cancelSubscriptionRequestSchema, type Subscription } from "@/contracts/finance";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { cancelSubscription } from "@/server/finance/offers";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

export const POST = apiRoute("POST /api/v1/subscriptions/[id]/cancel", async (request) => {
  const session = await requireStudent(request);
  // An old version cancels too. Nobody is made to load the page again to stop paying.
  await readBody(request, cancelSubscriptionRequestSchema);
  return reply((await cancelSubscription(session, pathId(request, 1))) satisfies Subscription, { session });
});
