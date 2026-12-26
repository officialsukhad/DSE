import { createRevisionTaskRequestSchema, revisionTasksQuerySchema, type RevisionTask, type revisionTasksResponseSchema } from "@/contracts/assessment";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { createTask, listTasks } from "@/server/learning/revision-tasks";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/revision-tasks", async (request) => {
  const session = await requireStudent(request);
  const tasks = await listTasks(session, readQuery(request, revisionTasksQuerySchema));
  return reply(tasks satisfies z.infer<typeof revisionTasksResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/revision-tasks", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createRevisionTaskRequestSchema);
  return reply((await createTask(session, body, key)) satisfies RevisionTask, { status: 201, session });
});
