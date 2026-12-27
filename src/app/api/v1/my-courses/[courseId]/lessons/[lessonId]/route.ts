import { localeQuerySchema } from "@/contracts/catalogue";
import type { StudentLesson } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readStudentLesson } from "@/server/learning/lessons";

export const GET = apiRoute("GET /api/v1/my-courses/[courseId]/lessons/[lessonId]", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readStudentLesson(session, pathId(request, 2), pathId(request), locale)) satisfies StudentLesson, { session });
});
