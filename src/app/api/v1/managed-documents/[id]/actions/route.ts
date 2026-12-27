import { courseItemActionSchema, type ManagedDocument } from "@/contracts/materials";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnDocument } from "@/server/learning/documents";

export const POST = apiRoute("POST /api/v1/managed-documents/[id]/actions", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, courseItemActionSchema);
  return reply((await actOnDocument(session, pathId(request, 1), body, key)) satisfies ManagedDocument, { session });
});
