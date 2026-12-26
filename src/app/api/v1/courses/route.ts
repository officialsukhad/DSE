import type { z } from "zod";
import { courseQuerySchema, type coursesResponseSchema } from "@/contracts/catalogue";
import { listCourses } from "@/server/catalogue/courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** The public courses, filtered, sorted and in pages. */
export const GET = apiRoute("GET /api/v1/courses", async (request) => {
  const query = readQuery(request, courseQuerySchema);
  return reply((await listCourses(query)) satisfies z.infer<typeof coursesResponseSchema>);
});
