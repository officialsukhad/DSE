import { contentOrderRequestSchema } from "@/contracts/publishing";
import { apiRoute } from "@/server/http/api-route";
import { pathPart } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { orderBytes } from "@/server/publishing/draft-size";
import { orderContent, requireContentAccess } from "@/server/publishing/site-content";

/** Puts the FAQs, tutors or reviews in a new order. */
export const PUT = apiRoute("PUT /api/v1/site-content/[kind]/order", async (request) => {
  const { session, kind } = await requireContentAccess(request, pathPart(request, 1), { to: "publish" });
  await orderContent(session, kind, await readBody(request, contentOrderRequestSchema, { maximumBytes: orderBytes }));
  return reply(null, { session });
});
