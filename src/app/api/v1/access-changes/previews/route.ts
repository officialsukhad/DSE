import { accessPreviewRequestSchema, type AccessPreview } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { previewAccess } from "@/server/operations/learners";

export const POST = apiRoute("POST /api/v1/access-changes/previews", async (request) => {
  const session = await requirePermission(request, "access.grant");
  const body = await readBody(request, accessPreviewRequestSchema);
  return reply((await previewAccess(session, body)) satisfies AccessPreview, { status: 201, session });
});
