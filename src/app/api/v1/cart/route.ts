import { localeQuerySchema } from "@/contracts/catalogue";
import type { Cart } from "@/contracts/commerce";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { readCart } from "@/server/commerce/cart";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** The student's own cart, with the prices, places and problems of this moment. */
export const GET = apiRoute("GET /api/v1/cart", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readCart(session, locale)) satisfies Cart, { session });
});
