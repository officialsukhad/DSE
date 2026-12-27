import { disputeEvidenceRequestSchema, type Dispute } from "@/contracts/finance";
import { sendEvidence } from "@/server/finance/disputes";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/disputes/[id]/evidence", async (request) => {
  const session = await requirePermission(request, "dispute.manage");
  const body = await readBody(request, disputeEvidenceRequestSchema);
  return reply((await sendEvidence(session, pathId(request, 1), body)) satisfies Dispute, { session });
});
