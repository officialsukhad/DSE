import { aiSettingsSchema, type ManagedAi } from "@/contracts/assistant";
import { readManagedAi, saveManagedAi } from "@/server/ai/managed";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/managed-ai", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  return reply((await readManagedAi(session)) satisfies ManagedAi, { session });
});

export const PUT = apiRoute("PUT /api/v1/managed-ai", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const body = await readBody(request, aiSettingsSchema);
  return reply((await saveManagedAi(session, body)) satisfies ManagedAi, { session });
});
