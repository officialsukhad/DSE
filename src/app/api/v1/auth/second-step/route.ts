import { secondStepRequestSchema } from "@/contracts/auth";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { replyWithViewer } from "@/server/http/reply";
import { enterSecondStep } from "@/server/identity/second-step";

/** Accepts an authenticator or backup code. */
export const POST = apiRoute("POST /api/v1/auth/second-step", async (request) => {
  const { code } = await readBody(request, secondStepRequestSchema);
  return replyWithViewer(await enterSecondStep(request, code));
});
