import type { launchChecksResponseSchema } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listChecks } from "@/server/launch/launch";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/launch-checks", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  return reply((await listChecks(session)) satisfies z.infer<typeof launchChecksResponseSchema>, { session });
});
