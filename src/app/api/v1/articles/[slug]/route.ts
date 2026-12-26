import { localeQuerySchema } from "@/contracts/catalogue";
import type { Article } from "@/contracts/site-content";
import { readArticle } from "@/server/catalogue/site-content";
import { apiRoute } from "@/server/http/api-route";
import { pathSlug } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** One published article. */
export const GET = apiRoute("GET /api/v1/articles/[slug]", async (request) => {
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readArticle(pathSlug(request), locale)) satisfies Article);
});
