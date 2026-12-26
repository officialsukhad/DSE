import type { z } from "zod";
import { localeQuerySchema } from "@/contracts/catalogue";
import type { publicPagesResponseSchema } from "@/contracts/site-content";
import { listPages } from "@/server/catalogue/site-content";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** Which information pages are published, for the menus and the footer. */
export const GET = apiRoute("GET /api/v1/pages", async (request) => {
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await listPages(locale)) satisfies z.infer<typeof publicPagesResponseSchema>);
});
