import { signInRequestSchema } from "@/contracts/auth";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { replyWithViewer } from "@/server/http/reply";
import { signIn } from "@/server/identity/sign-in";

export const POST = apiRoute("POST /api/v1/auth/sign-in", async (request) => {
  const { email, password } = await readBody(request, signInRequestSchema);
  return replyWithViewer(await signIn(request.headers, email, password));
});
