import { selfMarkRequestSchema, type Result } from "@/contracts/assessment";
import { localeQuerySchema } from "@/contracts/catalogue";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { markOwnAnswer } from "@/server/learning/attempts";

export const PUT = apiRoute("PUT /api/v1/attempts/[id]/self-marks/[partId]", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  const { marks } = await readBody(request, selfMarkRequestSchema);
  return reply((await markOwnAnswer(session, pathId(request, 2), pathId(request), marks, locale)) satisfies Result, { session });
});
