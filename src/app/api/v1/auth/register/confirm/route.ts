import { confirmCodeRequestSchema } from "@/contracts/identity";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { replyWithViewer } from "@/server/http/reply";
import { confirmRegistration } from "@/server/identity/registration";

/** The right code creates the account and signs the person in. */
export const POST = apiRoute("POST /api/v1/auth/register/confirm", async (request) => {
  const { challengeId, code } = await readBody(request, confirmCodeRequestSchema);
  return replyWithViewer(await confirmRegistration(request.headers, challengeId, code));
});
