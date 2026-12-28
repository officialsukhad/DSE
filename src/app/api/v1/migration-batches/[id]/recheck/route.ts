import { batchVersionRequestSchema, type MigrationBatch } from "@/contracts/migration";
import { actOnBatch } from "@/server/former-shop/migration";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/migration-batches/[id]/recheck", async (request) => {
  const session = await requirePermission(request, "migration.run");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, batchVersionRequestSchema);
  return reply((await actOnBatch(session, pathId(request, 1), { action: "recheck", ...body }, key)) satisfies MigrationBatch, { session });
});
