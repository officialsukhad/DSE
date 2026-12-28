import { type LaunchCheck, saveCheckRequestSchema } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { pathPart } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveCheck } from "@/server/launch/launch";

export const PUT = apiRoute("PUT /api/v1/launch-checks/[key]", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const body = await readBody(request, saveCheckRequestSchema);
  return reply((await saveCheck(session, pathPart(request), body)) satisfies LaunchCheck, { session });
});
