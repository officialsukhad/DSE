import { bannerEventRequestSchema } from "@/contracts/campaigns";
import { countBanner } from "@/server/campaigns/campaigns";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { findSession } from "@/server/identity/session";
import { limitUses } from "@/server/limits/attempts";
import { bannerEvents } from "@/server/limits/limits";
import { networkOf } from "@/server/limits/network";

/** For anyone. The showing's own identifier makes a repeated request count once, so it needs no key. */
export const POST = apiRoute("POST /api/v1/banner-events", async (request) => {
  const body = await readBody(request, bannerEventRequestSchema);
  const session = await findSession(request.headers, { renew: true });
  await limitUses(bannerEvents(networkOf(request.headers)), () => countBanner(session, body));
  return reply(null, { session });
});
