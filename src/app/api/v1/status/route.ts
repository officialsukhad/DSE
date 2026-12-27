import type { Status } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { readStatus } from "@/server/operations/integrations";

export const GET = apiRoute("GET /api/v1/status", async () => {
  return reply((await readStatus()) satisfies Status);
});
