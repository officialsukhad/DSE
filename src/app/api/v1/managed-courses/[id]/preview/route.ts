import { localeQuerySchema, type CourseDetail } from "@/contracts/catalogue";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { previewCourse } from "@/server/publishing/courses";

/** The course page as a visitor would see it. Private, like every reply to staff. */
export const GET = apiRoute("GET /api/v1/managed-courses/[id]/preview", async (request) => {
  const session = await requirePermission(request, "course.edit", "course.approve");
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await previewCourse(session, pathId(request, 1), locale)) satisfies CourseDetail, { session });
});
