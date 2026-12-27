import { preferencesSchema, type Preferences } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import { readPreferences, savePreferences } from "@/server/operations/preferences";

export const GET = apiRoute("GET /api/v1/account/preferences", async (request) => {
  const session = await requireReady(request);
  return reply((await readPreferences(session)) satisfies Preferences, { session });
});

export const PUT = apiRoute("PUT /api/v1/account/preferences", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, preferencesSchema);
  return reply((await savePreferences(session, body)) satisfies Preferences, { session });
});
