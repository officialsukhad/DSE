import type { z } from "zod";
import { localeQuerySchema, type relatedCoursesResponseSchema } from "@/contracts/catalogue";
import { relatedCourses } from "@/server/catalogue/courses";
import { apiRoute } from "@/server/http/api-route";
import { pathSlug } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** Up to four courses like this one. */
export const GET = apiRoute("GET /api/v1/courses/[slug]/related", async (request) => {
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await relatedCourses(pathSlug(request, 1), locale)) satisfies z.infer<typeof relatedCoursesResponseSchema>);
});
