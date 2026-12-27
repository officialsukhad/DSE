import { managedFeedbackQuerySchema, type managedFeedbackResponseSchema } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listManagedFeedback } from "@/server/operations/feedback";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-feedback", async (request) => {
  const session = await requirePermission(request, "feedback.answer", "course.create");
  const query = readQuery(request, managedFeedbackQuerySchema);
  return reply((await listManagedFeedback(session, query)) satisfies z.infer<typeof managedFeedbackResponseSchema>, { session });
});
