import { performanceQuerySchema, type Performance } from "@/contracts/performance";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readPerformance } from "@/server/planning/performance";

export const GET = apiRoute("GET /api/v1/performance", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, performanceQuerySchema);
  return reply((await readPerformance(session, query)) satisfies Performance, { session });
});
