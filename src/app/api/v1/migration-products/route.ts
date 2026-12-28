import { migrationProductsQuerySchema, type migrationProductsResponseSchema } from "@/contracts/migration";
import { listProducts } from "@/server/former-shop/migration";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/migration-products", async (request) => {
  const session = await requirePermission(request, "migration.run");
  const query = readQuery(request, migrationProductsQuerySchema);
  return reply((await listProducts(session, query)) satisfies z.infer<typeof migrationProductsResponseSchema>, { session });
});
