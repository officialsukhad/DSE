import type { z } from "zod";
import { publicListQuerySchema, type articlesResponseSchema } from "@/contracts/site-content";
import { listArticles } from "@/server/catalogue/site-content";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** The published articles, newest first. */
export const GET = apiRoute("GET /api/v1/articles", async (request) => {
  const query = readQuery(request, publicListQuerySchema);
  return reply((await listArticles(query)) satisfies z.infer<typeof articlesResponseSchema>);
});
