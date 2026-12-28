import { addLicenceRequestSchema, type ManagedGroup, managedGroupsQuerySchema, type managedGroupsResponseSchema } from "@/contracts/group-orders";
import { addLicence, listManagedGroups } from "@/server/finance/group-orders";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-groups", async (request) => {
  const session = await requirePermission(request, "subscription.manage");
  const query = readQuery(request, managedGroupsQuerySchema);
  return reply((await listManagedGroups(session, query)) satisfies z.infer<typeof managedGroupsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/managed-groups", async (request) => {
  const session = await requirePermission(request, "subscription.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, addLicenceRequestSchema);
  return reply((await addLicence(session, body, key)) satisfies ManagedGroup, { status: 201, session });
});
