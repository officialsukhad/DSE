import { matchProductRequestSchema, type MigrationProduct } from "@/contracts/migration";
import { matchProduct } from "@/server/former-shop/migration";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/migration-products/[id]", async (request) => {
  const session = await requirePermission(request, "migration.run");
  const body = await readBody(request, matchProductRequestSchema);
  return reply((await matchProduct(session, pathId(request), body)) satisfies MigrationProduct, { session });
});
