import { saveMistakeRequestSchema, type Mistake } from "@/contracts/assessment";
import { localeQuerySchema } from "@/contracts/catalogue";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { saveMistake } from "@/server/learning/mistakes";

export const PUT = apiRoute("PUT /api/v1/mistakes/[id]", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  const body = await readBody(request, saveMistakeRequestSchema);
  return reply((await saveMistake(session, pathId(request), body, locale)) satisfies Mistake, { session });
});
