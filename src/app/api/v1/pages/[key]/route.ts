import { localeQuerySchema } from "@/contracts/catalogue";
import type { PublicPage } from "@/contracts/site-content";
import { readPage } from "@/server/catalogue/site-content";
import { apiRoute } from "@/server/http/api-route";
import { pathSlug } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** One published information page. */
export const GET = apiRoute("GET /api/v1/pages/[key]", async (request) => {
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readPage(pathSlug(request), locale)) satisfies PublicPage);
});
