import { resolveOrderRequestSchema, type ManagedOrder } from "@/contracts/commerce-staff";
import { resolveOrder } from "@/server/commerce/managed-orders";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

/** Decides about a payment that arrived and bought nothing. */
export const POST = apiRoute("POST /api/v1/managed-orders/[id]/resolve", async (request) => {
  const session = await requirePermission(request, "refund.approve");
  const key = readIdempotencyKey(request);
  const result = await resolveOrder(session, pathId(request, 1), await readBody(request, resolveOrderRequestSchema), key);
  return reply(result satisfies ManagedOrder, { session });
});
