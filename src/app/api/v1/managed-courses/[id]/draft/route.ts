import { saveCourseRequestSchema, type ManagedCourse } from "@/contracts/publishing";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveCourseDraft } from "@/server/publishing/courses";
import { draftBytes } from "@/server/publishing/draft-size";

/** Saves the whole draft, starting one from the live version if there is none. */
export const PUT = apiRoute("PUT /api/v1/managed-courses/[id]/draft", async (request) => {
  const session = await requirePermission(request, "course.edit", "course.approve");
  const id = pathId(request, 1);
  const course = await saveCourseDraft(session, id, await readBody(request, saveCourseRequestSchema, { maximumBytes: draftBytes }));
  return reply(course satisfies ManagedCourse, { session });
});
