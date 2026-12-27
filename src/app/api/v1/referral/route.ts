import type { Referral } from "@/contracts/finance";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { readReferral } from "@/server/finance/offers";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";

export const GET = apiRoute("GET /api/v1/referral", async (request) => {
  const session = await requireStudent(request);
  return reply((await readReferral(session)) satisfies Referral, { session });
});
