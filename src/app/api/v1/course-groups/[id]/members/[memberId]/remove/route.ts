import { type GroupMember, removeMemberRequestSchema } from "@/contracts/group-orders";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { removeMember } from "@/server/finance/group-orders";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

export const POST = apiRoute("POST /api/v1/course-groups/[id]/members/[memberId]/remove", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, removeMemberRequestSchema);
  return reply((await removeMember(session, pathId(request, 3), pathId(request, 1), body, key)) satisfies GroupMember, { session });
});
