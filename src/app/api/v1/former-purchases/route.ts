import { pageQuerySchema } from "@/contracts/api";
import type { formerPurchasesResponseSchema } from "@/contracts/migration";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { listFormerPurchases } from "@/server/former-shop/purchases";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/former-purchases", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listFormerPurchases(session, query)) satisfies z.infer<typeof formerPurchasesResponseSchema>, { session });
});
