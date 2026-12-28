import { decideOrderRequestSchema, type MigrationOrder } from "@/contracts/migration";
import { decideOrder } from "@/server/former-shop/migration";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/migration-orders/[id]/decision", async (request) => {
  const session = await requirePermission(request, "migration.run");
  const body = await readBody(request, decideOrderRequestSchema);
  return reply((await decideOrder(session, pathId(request, 1), body)) satisfies MigrationOrder, { session });
});
