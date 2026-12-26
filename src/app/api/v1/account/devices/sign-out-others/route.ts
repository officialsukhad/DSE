import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { signOutOthers } from "@/server/identity/devices";
import { requireReady } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/account/devices/sign-out-others", async (request) => {
  const session = await requireReady(request);
  await signOutOthers(session);
  return reply(null, { session });
});
