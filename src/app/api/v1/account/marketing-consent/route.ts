import { marketingConsentRequestSchema } from "@/contracts/account";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { saveMarketingConsent } from "@/server/identity/account";
import { requireReady } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/account/marketing-consent", async (request) => {
  const session = await requireReady(request);
  const { marketingConsent } = await readBody(request, marketingConsentRequestSchema);
  await saveMarketingConsent(session, marketingConsent);
  return reply(null, { session });
});
