import type { Reversal } from "@/contracts/migration";
import { readReversal } from "@/server/former-shop/migration";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/migration-batches/[id]/reversal", async (request) => {
  const session = await requirePermission(request, "migration.run");
  return reply((await readReversal(session, pathId(request, 1))) satisfies Reversal, { session });
});
