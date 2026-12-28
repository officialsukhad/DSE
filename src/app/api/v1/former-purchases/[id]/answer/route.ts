import { answerFormerPurchaseRequestSchema, type FormerPurchase } from "@/contracts/migration";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { answerFormerPurchase } from "@/server/former-shop/purchases";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

export const POST = apiRoute("POST /api/v1/former-purchases/[id]/answer", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, answerFormerPurchaseRequestSchema);
  return reply((await answerFormerPurchase(session, pathId(request, 1), body, key)) satisfies FormerPurchase, { session });
});
