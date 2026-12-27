import { moderationActionRequestSchema, type ModerationCase } from "@/contracts/community";
import { actOnCase } from "@/server/community/moderation";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/moderation-cases/[id]/actions", async (request) => {
  const session = await requirePermission(request, "community.moderate");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, moderationActionRequestSchema);
  return reply((await actOnCase(session, pathId(request, 1), body, key)) satisfies ModerationCase, { session });
});
