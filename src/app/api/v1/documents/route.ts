import type { z } from "zod";
import { documentsQuerySchema, type documentsResponseSchema } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listStudentDocuments } from "@/server/learning/reading";

export const GET = apiRoute("GET /api/v1/documents", async (request) => {
  const session = await requireStudent(request);
  const documents = await listStudentDocuments(session, readQuery(request, documentsQuerySchema));
  return reply(documents satisfies z.infer<typeof documentsResponseSchema>, { session });
});
