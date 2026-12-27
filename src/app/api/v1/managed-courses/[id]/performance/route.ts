import { localeQuerySchema } from "@/contracts/catalogue";
import type { CoursePerformance } from "@/contracts/performance";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readCoursePerformance } from "@/server/planning/performance";

export const GET = apiRoute("GET /api/v1/managed-courses/[id]/performance", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const query = readQuery(request, localeQuerySchema);
  return reply((await readCoursePerformance(session, pathId(request, 1), query.locale)) satisfies CoursePerformance, { session });
});
