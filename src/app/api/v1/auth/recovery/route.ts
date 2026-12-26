import { recoveryRequestSchema } from "@/contracts/auth";
import type { CodeChallenge } from "@/contracts/identity";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { startRecovery } from "@/server/identity/recovery";
import { networkOf } from "@/server/limits/network";

/** Emails a code if the account exists. The reply is the same if it does not. */
export const POST = apiRoute("POST /api/v1/auth/recovery", async (request) => {
  const key = readIdempotencyKey(request);
  const challenge = await startRecovery(await readBody(request, recoveryRequestSchema), key, networkOf(request.headers));
  return reply(challenge satisfies CodeChallenge, { status: 202 });
});
