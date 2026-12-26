import type { z } from "zod";
import { courseQuerySchema, type coursesResponseSchema } from "@/contracts/catalogue";
import { listCourses } from "@/server/catalogue/courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { limitUses } from "@/server/limits/attempts";
import { searches } from "@/server/limits/limits";
import { networkOf } from "@/server/limits/network";

/** The public courses, filtered, sorted and in pages. */
export const GET = apiRoute("GET /api/v1/courses", async (request) => {
  const query = readQuery(request, courseQuerySchema);
  const list = () => listCourses(query);
  const page = query.q === undefined ? await list() : await limitUses(searches(networkOf(request.headers)), list);
  return reply(page satisfies z.infer<typeof coursesResponseSchema>);
});
