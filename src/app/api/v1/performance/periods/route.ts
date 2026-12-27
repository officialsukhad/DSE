import { periodsQuerySchema, type periodsResponseSchema } from "@/contracts/performance";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listPeriods } from "@/server/planning/performance";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/performance/periods", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, periodsQuerySchema);
  return reply((await listPeriods(session, query)) satisfies z.infer<typeof periodsResponseSchema>, { session });
});
