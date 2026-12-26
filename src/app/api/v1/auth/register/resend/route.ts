import { resendCodeRequestSchema } from "@/contracts/auth";
import type { CodeChallenge } from "@/contracts/identity";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { resendRegistrationCode } from "@/server/identity/registration";

export const POST = apiRoute("POST /api/v1/auth/register/resend", async (request) => {
  const key = readIdempotencyKey(request);
  const { challengeId } = await readBody(request, resendCodeRequestSchema);
  return reply((await resendRegistrationCode(challengeId, key)) satisfies CodeChallenge, { status: 202 });
});
