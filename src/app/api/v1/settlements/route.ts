import { pageQuerySchema } from "@/contracts/api";
import { addSettlementRequestSchema, type Settlement, type settlementsResponseSchema } from "@/contracts/finance";
import { addSettlement, listSettlements } from "@/server/finance/settlements";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/settlements", async (request) => {
  const session = await requirePermission(request, "settlement.manage");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listSettlements(session, query)) satisfies z.infer<typeof settlementsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/settlements", async (request) => {
  const session = await requirePermission(request, "settlement.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, addSettlementRequestSchema);
  return reply((await addSettlement(session, body, key)) satisfies Settlement, { status: 201, session });
});
