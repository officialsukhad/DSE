import { removeCourse, requireStudent, saveCourse } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";

/** Adds a public course to the student's own wishlist. */
export const PUT = apiRoute("PUT /api/v1/wishlist/[courseId]", async (request) => {
  const session = await requireStudent(request);
  await saveCourse(session, "wishlist", pathId(request));
  return reply(null, { session });
});

/** Takes a course off it. */
export const DELETE = apiRoute("DELETE /api/v1/wishlist/[courseId]", async (request) => {
  const session = await requireStudent(request);
  await removeCourse(session, "wishlist", pathId(request));
  return reply(null, { session });
});
