import { localeQuerySchema, type CatalogueOptions } from "@/contracts/catalogue";
import { catalogueOptions } from "@/server/catalogue/courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** What the filters of the catalogue offer. */
export const GET = apiRoute("GET /api/v1/catalogue/options", async (request) => {
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await catalogueOptions(locale)) satisfies CatalogueOptions);
});
