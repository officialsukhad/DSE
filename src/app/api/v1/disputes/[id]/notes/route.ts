import { disputeNoteRequestSchema, type Dispute } from "@/contracts/finance";
import { addDisputeNote } from "@/server/finance/disputes";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/disputes/[id]/notes", async (request) => {
  const session = await requirePermission(request, "dispute.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, disputeNoteRequestSchema);
  return reply((await addDisputeNote(session, pathId(request, 1), body, key)) satisfies Dispute, { status: 201, session });
});
