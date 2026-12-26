import type { z } from "zod";
import type { managedSubjectsResponseSchema } from "@/contracts/publishing";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listSubjects } from "@/server/publishing/subjects";

/** Every subject, for whoever manages them and for the course form. */
export const GET = apiRoute("GET /api/v1/admin/subjects", async (request) => {
  const session = await requirePermission(request, "category.manage", "course.edit");
  return reply((await listSubjects(session)) satisfies z.infer<typeof managedSubjectsResponseSchema>, { session });
});
