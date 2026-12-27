import { localeQuerySchema } from "@/contracts/catalogue";
import type { StudentCourse } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readStudentCourse } from "@/server/learning/lessons";

/** The outline of a course that the student has, with their progress. */
export const GET = apiRoute("GET /api/v1/my-courses/[courseId]", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readStudentCourse(session, pathId(request), locale)) satisfies StudentCourse, { session });
});
