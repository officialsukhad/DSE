import { type Launch, pauseLaunchRequestSchema } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { pause } from "@/server/launch/launch";

export const POST = apiRoute("POST /api/v1/launch/pause", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, pauseLaunchRequestSchema);
  return reply((await pause(session, body, key)) satisfies Launch, { session });
});
