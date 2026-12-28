import { pageQuerySchema } from "@/contracts/api";
import { addBatchRequestSchema, type MigrationBatch, type migrationBatchesResponseSchema } from "@/contracts/migration";
import { addBatch, listBatches } from "@/server/former-shop/migration";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/migration-batches", async (request) => {
  const session = await requirePermission(request, "migration.run");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listBatches(session, query)) satisfies z.infer<typeof migrationBatchesResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/migration-batches", async (request) => {
  const session = await requirePermission(request, "migration.run");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, addBatchRequestSchema);
  return reply((await addBatch(session, body, key)) satisfies MigrationBatch, { status: 201, session });
});
