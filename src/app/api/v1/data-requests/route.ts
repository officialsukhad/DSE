import { pageQuerySchema } from "@/contracts/api";
import { openDataRequestSchema, type DataRequest, type dataRequestsResponseSchema } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import { listDataRequests, openDataRequest } from "@/server/operations/personal-data";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/data-requests", async (request) => {
  const session = await requireReady(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listDataRequests(session, query)) satisfies z.infer<typeof dataRequestsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/data-requests", async (request) => {
  const session = await requireReady(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, openDataRequestSchema);
  return reply((await openDataRequest(session, body, key)) satisfies DataRequest, { status: 201, session });
});
