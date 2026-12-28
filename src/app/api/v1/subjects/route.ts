import { localeQuerySchema, type SubjectsResponse } from "@/contracts/catalogue";
import { listSubjects } from "@/server/catalogue/courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** Every subject of the site. The catalogue's filters offer only those with a course. */
export const GET = apiRoute("GET /api/v1/subjects", async (request) => {
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await listSubjects(locale)) satisfies SubjectsResponse);
});
