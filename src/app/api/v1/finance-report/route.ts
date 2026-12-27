import type { FinanceReport } from "@/contracts/finance";
import { financeReport } from "@/server/finance/earnings";
import { apiRoute } from "@/server/http/api-route";
import { dayRangeSchema } from "@/server/http/day-range";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/finance-report", async (request) => {
  const session = await requirePermission(request, "financeReport.view");
  const query = readQuery(request, dayRangeSchema);
  return reply((await financeReport(session, query)) satisfies FinanceReport, { session });
});
