import { sendCodeRequestSchema } from "@/contracts/auth";
import type { CodeChallenge } from "@/contracts/identity";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { sendCode } from "@/server/identity/steps";

/** Sends a code by email. The address comes from the account, never from the request. */
export const POST = apiRoute("POST /api/v1/auth/email-code", async (request) => {
  const key = readIdempotencyKey(request);
  const { language } = await readBody(request, sendCodeRequestSchema);
  const { challenge, session } = await sendCode(request, "email", language, key);
  return reply(challenge satisfies CodeChallenge, { status: 202, session });
});
