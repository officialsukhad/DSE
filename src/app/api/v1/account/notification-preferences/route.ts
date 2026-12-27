import { saveNotificationPreferencesRequestSchema, type NotificationPreferences } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import { readNoticePreferences, saveNoticePreferences } from "@/server/operations/preferences";

export const GET = apiRoute("GET /api/v1/account/notification-preferences", async (request) => {
  const session = await requireReady(request);
  return reply((await readNoticePreferences(session)) satisfies NotificationPreferences, { session });
});

export const PUT = apiRoute("PUT /api/v1/account/notification-preferences", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, saveNotificationPreferencesRequestSchema);
  return reply((await saveNoticePreferences(session, body)) satisfies NotificationPreferences, { session });
});
