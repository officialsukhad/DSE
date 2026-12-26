import { retryEmailRequestSchema } from "@/contracts/commerce-staff";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { retryEmail } from "@/server/jobs/failed-emails";

/** Asks for one to be sent again. If it already waits, or was sent since, nothing more happens. */
export const POST = apiRoute("POST /api/v1/failed-emails/[id]/retry", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  const key = readIdempotencyKey(request);
  const { note } = await readBody(request, retryEmailRequestSchema);
  await retryEmail(session, pathId(request, 1), note, key);
  return reply(null, { session });
});
