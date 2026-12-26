import { confirmCodeRequestSchema } from "@/contracts/identity";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { replyWithViewer } from "@/server/http/reply";
import { confirmPhone } from "@/server/identity/steps";

export const POST = apiRoute("POST /api/v1/account/phone-code/confirm", async (request) => {
  const { challengeId, code } = await readBody(request, confirmCodeRequestSchema);
  return replyWithViewer(await confirmPhone(request, challengeId, code));
});
