import { createThreadRequestSchema, threadsQuerySchema, type Thread, type threadsResponseSchema } from "@/contracts/community";
import { createThread, listThreads } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/community/threads", async (request) => {
  const session = await requireReady(request);
  const query = readQuery(request, threadsQuerySchema);
  return reply((await listThreads(session, query)) satisfies z.infer<typeof threadsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/community/threads", async (request) => {
  const session = await requireReady(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createThreadRequestSchema);
  return reply((await createThread(session, body, key)) satisfies Thread, { status: 201, session });
});
