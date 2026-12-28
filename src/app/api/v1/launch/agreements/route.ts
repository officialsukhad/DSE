import { agreeRequestSchema, type Launch } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { agree } from "@/server/launch/launch";

export const POST = apiRoute("POST /api/v1/launch/agreements", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, agreeRequestSchema);
  return reply((await agree(session, body, key)) satisfies Launch, { session });
});
