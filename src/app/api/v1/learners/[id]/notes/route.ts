import { learnerNoteRequestSchema, type Learner } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { addLearnerNote } from "@/server/operations/learners";

export const POST = apiRoute("POST /api/v1/learners/[id]/notes", async (request) => {
  const session = await requirePermission(request, "learner.view");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, learnerNoteRequestSchema);
  return reply((await addLearnerNote(session, pathId(request, 1), body, key)) satisfies Learner, { status: 201, session });
});
