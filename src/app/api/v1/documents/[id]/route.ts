import { documentQuerySchema, type StudentDocument } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readStudentDocument } from "@/server/learning/reading";

export const GET = apiRoute("GET /api/v1/documents/[id]", async (request) => {
  const session = await requireStudent(request);
  const { number, locale } = readQuery(request, documentQuerySchema);
  return reply((await readStudentDocument(session, pathId(request), number, locale)) satisfies StudentDocument, { session });
});
