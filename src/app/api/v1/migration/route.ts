import type { Migration } from "@/contracts/migration";
import { readOverview } from "@/server/former-shop/migration";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/migration", async (request) => {
  const session = await requirePermission(request, "migration.run");
  return reply((await readOverview(session)) satisfies Migration, { session });
});
