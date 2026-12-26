import { changePasswordRequestSchema } from "@/contracts/account";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { changePassword } from "@/server/identity/account";

/** Ends every other session. */
export const PUT = apiRoute("PUT /api/v1/account/password", async (request) => {
  const { newPassword } = await readBody(request, changePasswordRequestSchema);
  return reply(null, { session: await changePassword(request, newPassword) });
});
