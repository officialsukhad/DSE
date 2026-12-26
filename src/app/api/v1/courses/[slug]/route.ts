import { localeQuerySchema, type CourseDetail } from "@/contracts/catalogue";
import { readCourse } from "@/server/catalogue/courses";
import { apiRoute } from "@/server/http/api-route";
import { pathSlug } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** One public course, with its outline. Never a lesson's content or address. */
export const GET = apiRoute("GET /api/v1/courses/[slug]", async (request) => {
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readCourse(pathSlug(request), locale)) satisfies CourseDetail);
});
