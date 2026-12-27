import { localeQuerySchema } from "@/contracts/catalogue";
import type { StudentTask } from "@/contracts/marking";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readStudentTask } from "@/server/learning/written-work";

export const GET = apiRoute("GET /api/v1/tasks/[id]", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readStudentTask(session, pathId(request), locale)) satisfies StudentTask, { session });
});
