import type { z } from "zod";
import { faqQuerySchema, type faqsResponseSchema } from "@/contracts/site-content";
import { listFaqs } from "@/server/catalogue/site-content";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** The published FAQs, in the order staff chose. */
export const GET = apiRoute("GET /api/v1/faqs", async (request) => {
  const query = readQuery(request, faqQuerySchema);
  return reply((await listFaqs(query)) satisfies z.infer<typeof faqsResponseSchema>);
});
