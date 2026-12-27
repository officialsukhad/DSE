import type { tutorRatingsResponseSchema } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { tutorRatings } from "@/server/operations/feedback";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/tutor-ratings", async (request) => {
  const session = await requirePermission(request, "course.create", "role.grant");
  return reply((await tutorRatings(session)) satisfies z.infer<typeof tutorRatingsResponseSchema>, { session });
});
