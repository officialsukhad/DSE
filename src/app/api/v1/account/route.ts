import type { Account } from "@/contracts/account";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { readAccount } from "@/server/identity/account";
import { requireReady } from "@/server/identity/session";

/** The signed-in person's own details. */
export const GET = apiRoute("GET /api/v1/account", async (request) => {
  const session = await requireReady(request);
  return reply((await readAccount(session)) satisfies Account, { session });
});
