import type { z } from "zod";
import { ordersQuerySchema, type ownedCoursesResponseSchema } from "@/contracts/commerce";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { listOwnedCourses } from "@/server/commerce/orders";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** The courses that the student bought, one row for each. */
export const GET = apiRoute("GET /api/v1/my-courses", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, ordersQuerySchema);
  return reply((await listOwnedCourses(session, query)) satisfies z.infer<typeof ownedCoursesResponseSchema>, { session });
});
