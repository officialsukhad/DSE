import type { ManagedTask } from "@/contracts/marking";
import { courseItemActionSchema } from "@/contracts/materials";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnTask } from "@/server/learning/tasks";

export const POST = apiRoute("POST /api/v1/managed-tasks/[id]/actions", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, courseItemActionSchema);
  return reply((await actOnTask(session, pathId(request, 1), body, key)) satisfies ManagedTask, { session });
});
