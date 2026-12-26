import type { z } from "zod";
import type { paymentPageSchema } from "@/contracts/commerce";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { openPage } from "@/server/commerce/checkout";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { limitUses } from "@/server/limits/attempts";
import { paymentPages } from "@/server/limits/limits";

/** The payment page that is still open, or a new try. Repeating it opens the same one, so nothing keeps the key. */
export const POST = apiRoute("POST /api/v1/orders/[orderId]/pay", async (request) => {
  const session = await requireStudent(request);
  readIdempotencyKey(request);
  const page = await limitUses(paymentPages(session.personId), () => openPage(session, pathId(request, 1)));
  return reply(page satisfies z.infer<typeof paymentPageSchema>, { session });
});
