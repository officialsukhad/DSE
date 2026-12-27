import { pageQuerySchema } from "@/contracts/api";
import { createReplyRequestSchema, type Post, type repliesResponseSchema } from "@/contracts/community";
import { createReply, listReplies } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/community/threads/[id]/replies", async (request) => {
  const session = await requireReady(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listReplies(session, pathId(request, 1), query)) satisfies z.infer<typeof repliesResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/community/threads/[id]/replies", async (request) => {
  const session = await requireReady(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createReplyRequestSchema);
  return reply((await createReply(session, pathId(request, 1), body, key)) satisfies Post, { status: 201, session });
});
