import type { z } from "zod";
import type { savedCoursesResponseSchema } from "@/contracts/catalogue";
import { readSavedCourses, requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";

/** Which courses are on the student's own two lists. */
export const GET = apiRoute("GET /api/v1/saved-courses", async (request) => {
  const session = await requireStudent(request);
  return reply((await readSavedCourses(session)) satisfies z.infer<typeof savedCoursesResponseSchema>, { session });
});
