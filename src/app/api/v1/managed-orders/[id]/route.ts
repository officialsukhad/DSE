import type { ManagedOrder } from "@/contracts/commerce-staff";
import { readManagedOrder } from "@/server/commerce/managed-orders";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

/** One order with its payments, ledger, access, papers and refunds. */
export const GET = apiRoute("GET /api/v1/managed-orders/[id]", async (request) => {
  const session = await requirePermission(request, "payment.view");
  return reply((await readManagedOrder(session, pathId(request))) satisfies ManagedOrder, { session });
});
