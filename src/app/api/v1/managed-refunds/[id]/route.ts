import type { ManagedRefund } from "@/contracts/commerce-staff";
import { readManagedRefund } from "@/server/commerce/refunds";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

/** One refund, with what each person did. */
export const GET = apiRoute("GET /api/v1/managed-refunds/[id]", async (request) => {
  const session = await requirePermission(request, "refund.approve");
  return reply((await readManagedRefund(session, pathId(request))) satisfies ManagedRefund, { session });
});
