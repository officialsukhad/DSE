import { cutoffRequestSchema, type Migration } from "@/contracts/migration";
import { setCutoff } from "@/server/former-shop/migration";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/migration/cutoff", async (request) => {
  const session = await requirePermission(request, "migration.run");
  const body = await readBody(request, cutoffRequestSchema);
  return reply((await setCutoff(session, body)) satisfies Migration, { session });
});
