import { confirmSecondStepSetupRequestSchema } from "@/contracts/account";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { confirmSecondStepSetup } from "@/server/identity/second-step";

/** Turns the second step on. The backup codes are never shown again. */
export const POST = apiRoute("POST /api/v1/account/second-step/confirm", async (request) => {
  const { code } = await readBody(request, confirmSecondStepSetupRequestSchema);
  const { body, session } = await confirmSecondStepSetup(request, code);
  return reply(body, { session });
});
