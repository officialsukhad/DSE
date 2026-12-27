import { pageQuerySchema } from "@/contracts/api";
import type { managedSubscriptionsResponseSchema } from "@/contracts/finance";
import { listManagedSubscriptions } from "@/server/finance/offers";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-subscriptions", async (request) => {
  const session = await requirePermission(request, "subscription.manage");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listManagedSubscriptions(session, query)) satisfies z.infer<typeof managedSubscriptionsResponseSchema>, { session });
});
