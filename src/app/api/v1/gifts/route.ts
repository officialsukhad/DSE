import { pageQuerySchema } from "@/contracts/api";
import type { paymentPageSchema } from "@/contracts/commerce";
import { addGiftRequestSchema, type giftsResponseSchema } from "@/contracts/group-orders";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { addGift, listGifts } from "@/server/finance/group-orders";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/gifts", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listGifts(session, query)) satisfies z.infer<typeof giftsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/gifts", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, addGiftRequestSchema);
  return reply((await addGift(session, body, key)) satisfies z.infer<typeof paymentPageSchema>, { status: 201, session });
});
