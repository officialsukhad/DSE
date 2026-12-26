import type { z } from "zod";
import { publicListQuerySchema, type reviewsResponseSchema } from "@/contracts/site-content";
import { listReviews } from "@/server/catalogue/site-content";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** The published reviews, in the order staff chose. */
export const GET = apiRoute("GET /api/v1/reviews", async (request) => {
  const query = readQuery(request, publicListQuerySchema);
  return reply((await listReviews(query)) satisfies z.infer<typeof reviewsResponseSchema>);
});
