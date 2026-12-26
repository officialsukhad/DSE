import type { z } from "zod";
import { pageQuerySchema } from "@/contracts/api";
import type { failedEmailsResponseSchema } from "@/contracts/commerce-staff";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listFailedEmails } from "@/server/jobs/failed-emails";

/** Emails that could not be sent. It never says who one is for. */
export const GET = apiRoute("GET /api/v1/failed-emails", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listFailedEmails(session, query)) satisfies z.infer<typeof failedEmailsResponseSchema>, { session });
});
