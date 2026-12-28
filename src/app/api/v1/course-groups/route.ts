import { pageQuerySchema } from "@/contracts/api";
import type { paymentPageSchema } from "@/contracts/commerce";
import { addGroupRequestSchema, type courseGroupsResponseSchema } from "@/contracts/group-orders";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { addGroup, listGroups } from "@/server/finance/group-orders";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/course-groups", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listGroups(session, query)) satisfies z.infer<typeof courseGroupsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/course-groups", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, addGroupRequestSchema);
  return reply((await addGroup(session, body, key)) satisfies z.infer<typeof paymentPageSchema>, { status: 201, session });
});
