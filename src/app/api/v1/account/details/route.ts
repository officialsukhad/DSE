import { detailsRequestSchema } from "@/contracts/account";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { saveDetails } from "@/server/identity/steps";

/** The name and phone typed at sign-in. Changing them later is S02.3. */
export const PUT = apiRoute("PUT /api/v1/account/details", async (request) => {
  const { body, session } = await saveDetails(request, await readBody(request, detailsRequestSchema));
  return reply(body, { session });
});
