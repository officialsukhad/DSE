import { goOnRequestSchema, type Launch } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { goOn } from "@/server/launch/launch";

export const POST = apiRoute("POST /api/v1/launch/stage", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, goOnRequestSchema);
  return reply((await goOn(session, body, key)) satisfies Launch, { session });
});
