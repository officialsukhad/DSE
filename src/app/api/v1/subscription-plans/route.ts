import { pageQuerySchema } from "@/contracts/api";
import type { subscriptionPlansResponseSchema } from "@/contracts/finance";
import { listOpenPlans } from "@/server/finance/offers";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/subscription-plans", async (request) => {
  const query = readQuery(request, pageQuerySchema);
  return reply((await listOpenPlans(query)) satisfies z.infer<typeof subscriptionPlansResponseSchema>);
});
