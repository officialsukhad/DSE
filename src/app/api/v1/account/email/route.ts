import { changeEmailRequestSchema } from "@/contracts/account";
import type { CodeChallenge } from "@/contracts/identity";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { startEmailChange } from "@/server/identity/account";

/** Emails a code to the new address. The reply is the same if it already has an account. */
export const POST = apiRoute("POST /api/v1/account/email", async (request) => {
  const key = readIdempotencyKey(request);
  const { challenge, session } = await startEmailChange(request, await readBody(request, changeEmailRequestSchema), key);
  return reply(challenge satisfies CodeChallenge, { status: 202, session });
});
