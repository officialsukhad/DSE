import { pageQuerySchema } from "@/contracts/api";
import { addCompensationRuleRequestSchema, type CompensationRule, type compensationRulesResponseSchema } from "@/contracts/finance";
import { addRule, listRules } from "@/server/finance/earnings";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/compensation-rules", async (request) => {
  const session = await requirePermission(request, "earning.approve");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listRules(session, query)) satisfies z.infer<typeof compensationRulesResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/compensation-rules", async (request) => {
  const session = await requirePermission(request, "earning.approve");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, addCompensationRuleRequestSchema);
  return reply((await addRule(session, body, key)) satisfies CompensationRule, { status: 201, session });
});
