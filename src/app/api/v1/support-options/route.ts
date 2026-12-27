import type { SupportOptions } from "@/contracts/support-desk";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { supportOptions } from "@/server/support/cases";

export const GET = apiRoute("GET /api/v1/support-options", async () => {
  return reply((await supportOptions()) satisfies SupportOptions);
});
