import { createTestRequestSchema, type ManagedTest, type managedTestsResponseSchema } from "@/contracts/assessment";
import { courseItemsQuerySchema } from "@/contracts/materials";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { createTest, listTests } from "@/server/learning/tests";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-tests", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const tests = await listTests(session, readQuery(request, courseItemsQuerySchema));
  return reply(tests satisfies z.infer<typeof managedTestsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/managed-tests", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createTestRequestSchema, { maximumBytes: 64 * 1024 });
  const test = await createTest(session, body, key);
  return reply(test satisfies ManagedTest, { status: 201, session });
});
