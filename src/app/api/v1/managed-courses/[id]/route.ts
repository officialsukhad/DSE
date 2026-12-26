import type { ManagedCourse } from "@/contracts/publishing";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readManagedCourse } from "@/server/publishing/courses";

/** One course, for its owner or whoever approves it. */
export const GET = apiRoute("GET /api/v1/managed-courses/[id]", async (request) => {
  const session = await requirePermission(request, "course.edit", "course.approve");
  return reply((await readManagedCourse(session, pathId(request))) satisfies ManagedCourse, { session });
});
