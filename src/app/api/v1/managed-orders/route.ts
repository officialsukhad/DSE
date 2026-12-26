import { managedOrdersQuerySchema, type managedOrdersResponseSchema } from "@/contracts/commerce-staff";
import { listManagedOrders } from "@/server/commerce/managed-orders";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { limitUses } from "@/server/limits/attempts";
import { staffSearches } from "@/server/limits/limits";
import type { z } from "zod";

/** Every order, for Finance and Super admins. */
export const GET = apiRoute("GET /api/v1/managed-orders", async (request) => {
  const session = await requirePermission(request, "payment.view");
  const query = readQuery(request, managedOrdersQuerySchema);
  const list = () => listManagedOrders(session, query);
  const page = query.q ? await limitUses(staffSearches(session.personId), list) : await list();
  return reply(page satisfies z.infer<typeof managedOrdersResponseSchema>, { session });
});
