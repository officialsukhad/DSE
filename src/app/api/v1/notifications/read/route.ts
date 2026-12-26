import { readNotificationsRequestSchema } from "@/contracts/commerce";
import { markRead } from "@/server/commerce/notifications";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

/** Marks some as read. Doing it again changes nothing. */
export const POST = apiRoute("POST /api/v1/notifications/read", async (request) => {
  const session = await requireReady(request);
  readIdempotencyKey(request);
  const { ids } = await readBody(request, readNotificationsRequestSchema);
  await markRead(session, ids);
  return reply(null, { session });
});
