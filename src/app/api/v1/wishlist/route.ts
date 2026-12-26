import type { z } from "zod";
import { wishlistQuerySchema, type wishlistResponseSchema } from "@/contracts/catalogue";
import { listWishlist, requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** The courses on the student's own wishlist, last saved first. */
export const GET = apiRoute("GET /api/v1/wishlist", async (request) => {
  const session = await requireStudent(request);
  const page = await listWishlist(session, readQuery(request, wishlistQuerySchema));
  return reply(page satisfies z.infer<typeof wishlistResponseSchema>, { session });
});
