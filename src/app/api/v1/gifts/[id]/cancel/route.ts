import { cancelGiftRequestSchema, type Gift } from "@/contracts/group-orders";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { cancelGift } from "@/server/finance/group-orders";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

export const POST = apiRoute("POST /api/v1/gifts/[id]/cancel", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, cancelGiftRequestSchema);
  return reply((await cancelGift(session, pathId(request, 1), body, key)) satisfies Gift, { session });
});
