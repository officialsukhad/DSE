import { saveTaskRequestSchema, type ManagedTask } from "@/contracts/marking";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readTask, saveTask } from "@/server/learning/tasks";

export const GET = apiRoute("GET /api/v1/managed-tasks/[id]", async (request) => {
  const session = await requirePermission(request, "course.edit");
  return reply((await readTask(session, pathId(request))) satisfies ManagedTask, { session });
});

export const PUT = apiRoute("PUT /api/v1/managed-tasks/[id]", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const body = await readBody(request, saveTaskRequestSchema, { maximumBytes: 256 * 1024 });
  return reply((await saveTask(session, pathId(request), body)) satisfies ManagedTask, { session });
});
