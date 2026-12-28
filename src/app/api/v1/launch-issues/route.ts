import { addIssueRequestSchema, type LaunchIssue, launchIssuesQuerySchema, type launchIssuesResponseSchema } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { addIssue, listIssues } from "@/server/launch/launch";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/launch-issues", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const query = readQuery(request, launchIssuesQuerySchema);
  return reply((await listIssues(session, query)) satisfies z.infer<typeof launchIssuesResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/launch-issues", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, addIssueRequestSchema);
  return reply((await addIssue(session, body, key)) satisfies LaunchIssue, { status: 201, session });
});
