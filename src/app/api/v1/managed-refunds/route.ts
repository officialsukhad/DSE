import {
  managedRefundsQuerySchema,
  startRefundRequestSchema,
  type ManagedRefund,
  type managedRefundsResponseSchema,
} from "@/contracts/commerce-staff";
import { listManagedRefunds, startRefund } from "@/server/commerce/refunds";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { limitUses } from "@/server/limits/attempts";
import { staffSearches } from "@/server/limits/limits";
import type { z } from "zod";

/** Those waiting for a decision come first. */
export const GET = apiRoute("GET /api/v1/managed-refunds", async (request) => {
  const session = await requirePermission(request, "refund.approve");
  const query = readQuery(request, managedRefundsQuerySchema);
  const list = () => listManagedRefunds(session, query);
  const page = query.q ? await limitUses(staffSearches(session.personId), list) : await list();
  return reply(page satisfies z.infer<typeof managedRefundsResponseSchema>, { session });
});

/** Starts one without a student's request. Someone else always has to agree. */
export const POST = apiRoute("POST /api/v1/managed-refunds", async (request) => {
  const session = await requirePermission(request, "refund.approve");
  const key = readIdempotencyKey(request);
  const refund = await startRefund(session, await readBody(request, startRefundRequestSchema), key);
  return reply(refund satisfies ManagedRefund, { status: 201, session });
});
