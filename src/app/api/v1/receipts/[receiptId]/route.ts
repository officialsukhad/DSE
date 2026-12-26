import type { Receipt } from "@/contracts/commerce";
import { readReceipt } from "@/server/commerce/receipts";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

/** For its student, and for Finance and Super admins. Someone else's cannot be found. */
export const GET = apiRoute("GET /api/v1/receipts/[receiptId]", async (request) => {
  const session = await requireReady(request);
  return reply((await readReceipt(session, pathId(request))) satisfies Receipt, { session });
});
