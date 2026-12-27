import { localeQuerySchema } from "@/contracts/catalogue";
import type { SiteMenus } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readMenus } from "@/server/operations/media";

export const GET = apiRoute("GET /api/v1/site-menus", async (request) => {
  // Every entry has both languages, so the reply is the same for each.
  readQuery(request, localeQuerySchema);
  return reply((await readMenus()) satisfies SiteMenus);
});
