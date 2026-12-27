import { moveCourseRequestSchema } from "@/contracts/operations";
import type { ManagedCourse } from "@/contracts/publishing";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { moveCourse } from "@/server/operations/courses";

export const POST = apiRoute("POST /api/v1/managed-courses/[id]/owner", async (request) => {
  const session = await requirePermission(request, "role.grant");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, moveCourseRequestSchema);
  return reply((await moveCourse(session, pathId(request, 1), body, key)) satisfies ManagedCourse, { session });
});
