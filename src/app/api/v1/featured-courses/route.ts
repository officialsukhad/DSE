import { featuredCoursesSchema } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readFeatured, saveFeatured } from "@/server/operations/courses";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/featured-courses", async (request) => {
  const session = await requirePermission(request, "course.publish");
  return reply((await readFeatured(session)) satisfies z.infer<typeof featuredCoursesSchema>, { session });
});

export const PUT = apiRoute("PUT /api/v1/featured-courses", async (request) => {
  const session = await requirePermission(request, "course.publish");
  const body = await readBody(request, featuredCoursesSchema);
  return reply((await saveFeatured(session, body)) satisfies z.infer<typeof featuredCoursesSchema>, { session });
});
