import { createTaskRequestSchema, type ManagedTask, type managedTasksResponseSchema } from "@/contracts/marking";
import { courseItemsQuerySchema } from "@/contracts/materials";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { createTask, listTasks } from "@/server/learning/tasks";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-tasks", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const tasks = await listTasks(session, readQuery(request, courseItemsQuerySchema));
  return reply(tasks satisfies z.infer<typeof managedTasksResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/managed-tasks", async (request) => {
  const session = await requirePermission(request, "course.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createTaskRequestSchema, { maximumBytes: 256 * 1024 });
  const task = await createTask(session, body, key);
  return reply(task satisfies ManagedTask, { status: 201, session });
});
