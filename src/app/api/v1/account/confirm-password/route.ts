import { confirmPasswordRequestSchema } from "@/contracts/account";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { confirmPassword } from "@/server/identity/account";

/** Allows sensitive changes for 10 minutes, in this session. */
export const POST = apiRoute("POST /api/v1/account/confirm-password", async (request) => {
  const { password } = await readBody(request, confirmPasswordRequestSchema);
  return reply(null, { session: await confirmPassword(request, password) });
});
