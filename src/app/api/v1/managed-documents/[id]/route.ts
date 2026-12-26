import { saveDocumentRequestSchema, type ManagedDocument } from "@/contracts/materials";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readDocument, saveDocument } from "@/server/learning/documents";

export const GET = apiRoute("GET /api/v1/managed-documents/[id]", async (request) => {
  const session = await requirePermission(request, "course.edit");
  return reply((await readDocument(session, pathId(request))) satisfies ManagedDocument, { session });
});

export const PUT = apiRoute("PUT /api/v1/managed-documents/[id]", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const body = await readBody(request, saveDocumentRequestSchema);
  return reply((await saveDocument(session, pathId(request), body)) satisfies ManagedDocument, { session });
});
