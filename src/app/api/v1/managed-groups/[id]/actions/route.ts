import { type ManagedGroup, managedGroupActionRequestSchema } from "@/contracts/group-orders";
import { actOnGroup } from "@/server/finance/group-orders";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/managed-groups/[id]/actions", async (request) => {
  const session = await requirePermission(request, "subscription.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, managedGroupActionRequestSchema);
  return reply((await actOnGroup(session, pathId(request, 1), body, key)) satisfies ManagedGroup, { session });
});
