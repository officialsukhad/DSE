import { acceptTermsRequestSchema } from "@/contracts/account";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { replyWithViewer } from "@/server/http/reply";
import { acceptTerms } from "@/server/identity/steps";

export const POST = apiRoute("POST /api/v1/account/terms", async (request) =>
  replyWithViewer(await acceptTerms(request, await readBody(request, acceptTermsRequestSchema))),
);
