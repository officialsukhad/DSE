import { type Launch, saveScopeRequestSchema } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveScope } from "@/server/launch/launch";

export const PUT = apiRoute("PUT /api/v1/launch/scope", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const body = await readBody(request, saveScopeRequestSchema);
  return reply((await saveScope(session, body)) satisfies Launch, { session });
});
