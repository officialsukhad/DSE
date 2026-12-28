import { migrationOrdersQuerySchema, type migrationOrdersResponseSchema } from "@/contracts/migration";
import { listOrders } from "@/server/former-shop/migration";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/migration-batches/[id]/orders", async (request) => {
  const session = await requirePermission(request, "migration.run");
  const query = readQuery(request, migrationOrdersQuerySchema);
  return reply((await listOrders(session, pathId(request, 1), query)) satisfies z.infer<typeof migrationOrdersResponseSchema>, { session });
});
