import { courseStudentsQuerySchema, type courseStudentsResponseSchema } from "@/contracts/performance";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listCourseStudents } from "@/server/planning/performance";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-courses/[id]/students", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const query = readQuery(request, courseStudentsQuerySchema);
  return reply((await listCourseStudents(session, pathId(request, 1), query)) satisfies z.infer<typeof courseStudentsResponseSchema>, { session });
});
