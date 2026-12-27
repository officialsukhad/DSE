import { pageQuerySchema } from "@/contracts/api";
import { createPlanRequestSchema, type SubscriptionPlan, type subscriptionPlansResponseSchema } from "@/contracts/finance";
import { addPlan, listManagedPlans } from "@/server/finance/offers";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-plans", async (request) => {
  const session = await requirePermission(request, "subscription.manage");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listManagedPlans(session, query)) satisfies z.infer<typeof subscriptionPlansResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/managed-plans", async (request) => {
  const session = await requirePermission(request, "subscription.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createPlanRequestSchema);
  return reply((await addPlan(session, body, key)) satisfies SubscriptionPlan, { status: 201, session });
});
