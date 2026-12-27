import { localeQuerySchema } from "@/contracts/catalogue";
import type { Programme } from "@/contracts/jupas";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathPart } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readProgramme } from "@/server/planning/jupas";

export const GET = apiRoute("GET /api/v1/jupas/programmes/[code]", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, localeQuerySchema);
  return reply((await readProgramme(session, pathPart(request), query.locale)) satisfies Programme, { session });
});
