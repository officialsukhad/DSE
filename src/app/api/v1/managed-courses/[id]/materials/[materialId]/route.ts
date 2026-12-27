import { materialReviewQuerySchema, type MaterialReview } from "@/contracts/material-review";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { reviewMaterial } from "@/server/learning/materials";

/** One material as a lesson names it, answers included, so that nothing is approved unseen. */
export const GET = apiRoute("GET /api/v1/managed-courses/[id]/materials/[materialId]", async (request) => {
  const session = await requirePermission(request, "course.edit", "course.approve");
  const { number } = readQuery(request, materialReviewQuerySchema);
  return reply((await reviewMaterial(session, pathId(request, 2), pathId(request), number)) satisfies MaterialReview, { session });
});
