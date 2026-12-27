import { localeQuerySchema } from "@/contracts/catalogue";
import type { periodDetailSchema } from "@/contracts/performance";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathPart } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readPeriod } from "@/server/planning/performance";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/performance/periods/[key]", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, localeQuerySchema);
  return reply((await readPeriod(session, pathPart(request), query.locale)) satisfies z.infer<typeof periodDetailSchema>, { session });
});
