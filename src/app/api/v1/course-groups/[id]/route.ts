import type { CourseGroup } from "@/contracts/group-orders";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { readGroup } from "@/server/finance/group-orders";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";

export const GET = apiRoute("GET /api/v1/course-groups/[id]", async (request) => {
  const session = await requireStudent(request);
  return reply((await readGroup(session, pathId(request))) satisfies CourseGroup, { session });
});
