import type { MigrationComparison } from "@/contracts/migration";
import { readComparison } from "@/server/former-shop/migration";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/migration-batches/[id]/comparison", async (request) => {
  const session = await requirePermission(request, "migration.run");
  return reply((await readComparison(session, pathId(request, 1))) satisfies MigrationComparison, { session });
});
