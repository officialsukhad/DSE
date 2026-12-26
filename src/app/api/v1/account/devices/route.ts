import { pageQuerySchema } from "@/contracts/api";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listDevices } from "@/server/identity/devices";
import { requireReady } from "@/server/identity/session";

/** The browsers that are signed in. It shows no address or location. */
export const GET = apiRoute("GET /api/v1/account/devices", async (request) => {
  const session = await requireReady(request);
  return reply(await listDevices(session, readQuery(request, pageQuerySchema)), { session });
});
