import { courseItemsQuerySchema, createDocumentRequestSchema, type ManagedDocument, type managedDocumentsResponseSchema } from "@/contracts/materials";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { createDocument, listDocuments } from "@/server/learning/documents";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-documents", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const documents = await listDocuments(session, readQuery(request, courseItemsQuerySchema));
  return reply(documents satisfies z.infer<typeof managedDocumentsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/managed-documents", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const key = readIdempotencyKey(request);
  const document = await createDocument(session, await readBody(request, createDocumentRequestSchema), key);
  return reply(document satisfies ManagedDocument, { status: 201, session });
});
