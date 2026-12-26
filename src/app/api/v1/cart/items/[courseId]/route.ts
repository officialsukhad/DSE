import { localeQuerySchema } from "@/contracts/catalogue";
import { cartItemRequestSchema, type Cart } from "@/contracts/commerce";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { removeItem, saveItem } from "@/server/commerce/cart";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** Adds a course, moves it between the cart and "save for later", or changes its batches. */
export const PUT = apiRoute("PUT /api/v1/cart/items/[courseId]", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  const item = await readBody(request, cartItemRequestSchema);
  return reply((await saveItem(session, pathId(request), item, locale)) satisfies Cart, { session });
});

/** Takes a course off either list. */
export const DELETE = apiRoute("DELETE /api/v1/cart/items/[courseId]", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await removeItem(session, pathId(request), locale)) satisfies Cart, { session });
});
