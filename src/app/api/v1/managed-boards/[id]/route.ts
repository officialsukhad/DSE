import { saveBoardRequestSchema, type ManagedBoard } from "@/contracts/community";
import { saveBoard } from "@/server/community/moderation";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission, requireProof } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/managed-boards/[id]", async (request) => {
  const session = await requirePermission(request, "community.manage");
  requireProof(session);
  const body = await readBody(request, saveBoardRequestSchema);
  return reply((await saveBoard(session, pathId(request), body)) satisfies ManagedBoard, { session });
});
