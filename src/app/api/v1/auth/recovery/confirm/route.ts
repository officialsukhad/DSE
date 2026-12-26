import { confirmRecoveryRequestSchema } from "@/contracts/auth";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { confirmRecovery } from "@/server/identity/recovery";
import { networkOf } from "@/server/limits/network";

/** Sets a new password and ends every session. The person then signs in as usual. */
export const POST = apiRoute("POST /api/v1/auth/recovery/confirm", async (request) => {
  await confirmRecovery(await readBody(request, confirmRecoveryRequestSchema), networkOf(request.headers));
  return reply(null);
});
