import { registerRequestSchema } from "@/contracts/auth";
import type { CodeChallenge } from "@/contracts/identity";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { register } from "@/server/identity/registration";
import { networkOf } from "@/server/limits/network";

/** Keeps the registration and emails a code. The reply is the same for an email that has an account. */
export const POST = apiRoute("POST /api/v1/auth/register", async (request) => {
  const key = readIdempotencyKey(request);
  const challenge = await register(await readBody(request, registerRequestSchema), key, networkOf(request.headers));
  return reply(challenge satisfies CodeChallenge, { status: 202 });
});
