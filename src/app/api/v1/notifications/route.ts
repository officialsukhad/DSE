import type { z } from "zod";
import { ordersQuerySchema, type notificationsResponseSchema } from "@/contracts/commerce";
import { listNotifications } from "@/server/commerce/notifications";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

/** What happened, for anyone signed in, newest first. */
export const GET = apiRoute("GET /api/v1/notifications", async (request) => {
  const session = await requireReady(request);
  const query = readQuery(request, ordersQuerySchema);
  return reply((await listNotifications(session, query)) satisfies z.infer<typeof notificationsResponseSchema>, { session });
});
