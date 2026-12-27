import { localeQuerySchema } from "@/contracts/catalogue";
import { announcePolicyRequestSchema, type policyChangesResponseSchema } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { announcePolicy, policyChanges } from "@/server/operations/policies";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/policy-changes", async (request) => {
  const query = readQuery(request, localeQuerySchema);
  return reply((await policyChanges(query.locale)) satisfies z.infer<typeof policyChangesResponseSchema>);
});

export const POST = apiRoute("POST /api/v1/policy-changes", async (request) => {
  const session = await requirePermission(request, "policy.publish");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, announcePolicyRequestSchema);
  await announcePolicy(session, body, key);
  return reply(null, { session });
});
