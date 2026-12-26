import { refundActionRequestSchema, type ManagedRefund } from "@/contracts/commerce-staff";
import { actOnRefund } from "@/server/commerce/refunds";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

/** Approves, confirms, refuses or sends again. The database decides whether this person may. */
export const POST = apiRoute("POST /api/v1/managed-refunds/[id]/actions", async (request) => {
  const session = await requirePermission(request, "refund.approve");
  const key = readIdempotencyKey(request);
  const result = await actOnRefund(session, pathId(request, 1), await readBody(request, refundActionRequestSchema), key);
  return reply(result satisfies ManagedRefund, { session });
});
