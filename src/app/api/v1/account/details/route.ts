import { detailsRequestSchema } from "@/contracts/account";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { saveDetails } from "@/server/identity/steps";

/** The name and phone, typed at every sign-in. Changing them later needs the password again. */
export const PUT = apiRoute("PUT /api/v1/account/details", async (request) => {
  const { body, session } = await saveDetails(request, await readBody(request, detailsRequestSchema));
  return reply(body, { session });
});
