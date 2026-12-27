import { localeQuerySchema } from "@/contracts/catalogue";
import type { WrittenWork } from "@/contracts/marking";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readWrittenWork } from "@/server/learning/written-work";

export const GET = apiRoute("GET /api/v1/written-work/[id]", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readWrittenWork(session, pathId(request), locale)) satisfies WrittenWork, { session });
});
