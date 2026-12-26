import { searchQuerySchema, type SearchResponse } from "@/contracts/catalogue";
import { search } from "@/server/catalogue/search";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** A few of everything public that matches. The course list has the rest of the courses. */
export const GET = apiRoute("GET /api/v1/search", async (request) => {
  const { q, locale } = readQuery(request, searchQuerySchema);
  return reply((await search(q, locale)) satisfies SearchResponse);
});
