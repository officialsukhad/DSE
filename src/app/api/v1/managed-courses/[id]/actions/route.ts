import { courseActionRequestSchema, type ManagedCourse } from "@/contracts/publishing";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnCourse } from "@/server/publishing/courses";

/** Submits, approves, publishes and the rest. The database decides whether this person may do it to this course. */
export const POST = apiRoute("POST /api/v1/managed-courses/[id]/actions", async (request) => {
  const session = await requirePermission(request, "course.edit", "course.approve");
  const key = readIdempotencyKey(request);
  const course = await actOnCourse(session, pathId(request, 1), await readBody(request, courseActionRequestSchema), key);
  return reply(course satisfies ManagedCourse, { session });
});
