import type { ModerationCase } from "@/contracts/community";
import { readCase } from "@/server/community/moderation";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/moderation-cases/[id]", async (request) => {
  const session = await requirePermission(request, "community.moderate");
  return reply((await readCase(session, pathId(request))) satisfies ModerationCase, { session });
});
