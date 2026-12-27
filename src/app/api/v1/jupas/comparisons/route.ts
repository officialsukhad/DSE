import { localeQuerySchema } from "@/contracts/catalogue";
import { comparisonRequestSchema, type Comparison } from "@/contracts/jupas";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { compareProgrammes } from "@/server/planning/jupas";

export const POST = apiRoute("POST /api/v1/jupas/comparisons", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, localeQuerySchema);
  const body = await readBody(request, comparisonRequestSchema);
  return reply((await compareProgrammes(session, body, query.locale)) satisfies Comparison, { session });
});
