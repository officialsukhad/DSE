import { siteSettingsSchema, type SiteSettings } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readSettings, saveSettings } from "@/server/operations/site";

export const GET = apiRoute("GET /api/v1/site-settings", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  return reply((await readSettings(session)) satisfies SiteSettings, { session });
});

export const PUT = apiRoute("PUT /api/v1/site-settings", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const body = await readBody(request, siteSettingsSchema);
  return reply((await saveSettings(session, body)) satisfies SiteSettings, { session });
});
