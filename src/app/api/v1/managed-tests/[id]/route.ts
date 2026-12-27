import { saveTestRequestSchema, type ManagedTest } from "@/contracts/assessment";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readTest, saveTest } from "@/server/learning/tests";

export const GET = apiRoute("GET /api/v1/managed-tests/[id]", async (request) => {
  const session = await requirePermission(request, "course.edit");
  return reply((await readTest(session, pathId(request))) satisfies ManagedTest, { session });
});

export const PUT = apiRoute("PUT /api/v1/managed-tests/[id]", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const body = await readBody(request, saveTestRequestSchema, { maximumBytes: 64 * 1024 });
  return reply((await saveTest(session, pathId(request), body)) satisfies ManagedTest, { session });
});
