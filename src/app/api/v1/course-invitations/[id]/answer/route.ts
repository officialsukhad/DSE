import { answerInvitationRequestSchema, type CourseInvitation } from "@/contracts/group-orders";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { answerInvitation } from "@/server/finance/group-orders";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

export const POST = apiRoute("POST /api/v1/course-invitations/[id]/answer", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, answerInvitationRequestSchema);
  return reply((await answerInvitation(session, pathId(request, 1), body, key)) satisfies CourseInvitation, { session });
});
