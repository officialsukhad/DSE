import type { SupportReport } from "@/contracts/support-desk";
import { apiRoute } from "@/server/http/api-route";
import { dayRangeSchema } from "@/server/http/day-range";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { supportReport } from "@/server/support/cases";

export const GET = apiRoute("GET /api/v1/support-report", async (request) => {
  const session = await requirePermission(request, "analytics.view");
  const query = readQuery(request, dayRangeSchema);
  return reply((await supportReport(session, query)) satisfies SupportReport, { session });
});
