import type { z } from "zod";
import { checkoutRequestSchema, type paymentPageSchema } from "@/contracts/commerce";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { checkOut } from "@/server/commerce/checkout";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { limitUses } from "@/server/limits/attempts";
import { paymentPages } from "@/server/limits/limits";

/** Makes an unpaid order, holds its places, and gives the address of the payment page. It gives no access. */
export const POST = apiRoute("POST /api/v1/checkout", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const wanted = await readBody(request, checkoutRequestSchema);
  const page = await limitUses(paymentPages(session.personId), () => checkOut(session, wanted, key));
  return reply(page satisfies z.infer<typeof paymentPageSchema>, { status: 201, session });
});
