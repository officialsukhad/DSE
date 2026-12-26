import { confirmCodeRequestSchema } from "@/contracts/identity";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { confirmEmailChange } from "@/server/identity/account";

/** Changes the email. The old address is told. */
export const POST = apiRoute("POST /api/v1/account/email/confirm", async (request) => {
  const { challengeId, code } = await readBody(request, confirmCodeRequestSchema);
  return reply(null, { session: await confirmEmailChange(request, challengeId, code) });
});
