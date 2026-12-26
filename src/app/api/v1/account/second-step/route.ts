import { confirmCodeRequestSchema } from "@/contracts/identity";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { startSecondStepSetup } from "@/server/identity/second-step";

/** Makes a key for an authenticator app. It does nothing until it is confirmed. */
export const POST = apiRoute("POST /api/v1/account/second-step", async (request) => {
  const { challengeId, code } = await readBody(request, confirmCodeRequestSchema);
  const { body, session } = await startSecondStepSetup(request, challengeId, code);
  return reply(body, { session });
});
