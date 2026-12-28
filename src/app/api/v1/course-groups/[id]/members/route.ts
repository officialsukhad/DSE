import { pageQuerySchema } from "@/contracts/api";
import { type CourseGroup, type groupMembersResponseSchema, inviteMembersRequestSchema } from "@/contracts/group-orders";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { inviteMembers, listMembers } from "@/server/finance/group-orders";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/course-groups/[id]/members", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listMembers(session, pathId(request, 1), query)) satisfies z.infer<typeof groupMembersResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/course-groups/[id]/members", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, inviteMembersRequestSchema);
  return reply((await inviteMembers(session, pathId(request, 1), body, key)) satisfies CourseGroup, { session });
});
