import type { AvailableMaterials } from "@/contracts/materials";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listMaterials } from "@/server/learning/materials";

/** What the tutor can put in a lesson of this course. */
export const GET = apiRoute("GET /api/v1/managed-courses/[id]/materials", async (request) => {
  const session = await requirePermission(request, "course.edit");
  return reply((await listMaterials(session, pathId(request, 1))) satisfies AvailableMaterials, { session });
});
