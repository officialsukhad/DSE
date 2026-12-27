import type { Result } from "@/contracts/assessment";
import { localeQuerySchema } from "@/contracts/catalogue";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readResult } from "@/server/learning/attempts";

export const GET = apiRoute("GET /api/v1/attempts/[id]/result", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readResult(session, pathId(request, 1), locale)) satisfies Result, { session });
});
