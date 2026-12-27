import { pageQuerySchema } from "@/contracts/api";
import type { paymentPageSchema } from "@/contracts/commerce";
import { startSubscriptionRequestSchema, type subscriptionsResponseSchema } from "@/contracts/finance";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { listSubscriptions, startSubscription } from "@/server/finance/offers";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/subscriptions", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listSubscriptions(session, query)) satisfies z.infer<typeof subscriptionsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/subscriptions", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, startSubscriptionRequestSchema);
  return reply((await startSubscription(session, body, key)) satisfies z.infer<typeof paymentPageSchema>, { status: 201, session });
});
