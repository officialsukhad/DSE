import type { RefundUsage } from "@/contracts/learning";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readRefundUsage } from "@/server/learning/home";

/** How much of each course was used since the purchase. */
export const GET = apiRoute("GET /api/v1/managed-refunds/[id]/usage", async (request) => {
  const session = await requirePermission(request, "refund.approve");
  return reply((await readRefundUsage(session, pathId(request, 1))) satisfies RefundUsage, { session });
});
