import type { Integration } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { pathPart } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { checkIntegration } from "@/server/operations/integrations";

export const POST = apiRoute("POST /api/v1/integrations/[key]/check", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  return reply((await checkIntegration(session, pathPart(request, 1))) satisfies Integration, { session });
});
