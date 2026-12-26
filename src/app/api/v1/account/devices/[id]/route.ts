import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { signOutDevice } from "@/server/identity/devices";
import { endSession, requireReady } from "@/server/identity/session";

/** Signs one browser out. It needs no password, because a lost device is urgent. */
export const DELETE = apiRoute("DELETE /api/v1/account/devices/[id]", async (request) => {
  const session = await requireReady(request);
  const isThisOne = await signOutDevice(session, new URL(request.url).pathname.split("/").at(-1)!);
  return reply(null, { session: isThisOne ? { cookies: [await endSession(request.headers)] } : session });
});
