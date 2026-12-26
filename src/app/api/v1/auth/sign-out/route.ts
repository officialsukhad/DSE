import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { endSession } from "@/server/identity/session";

/** Works even if the session had already ended. */
export const POST = apiRoute("POST /api/v1/auth/sign-out", async (request) =>
  reply(null, { session: { cookies: [await endSession(request.headers)] } }),
);
