import { tasksQuerySchema, type tasksResponseSchema } from "@/contracts/marking";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listStudentTasks } from "@/server/learning/written-work";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/tasks", async (request) => {
  const session = await requireStudent(request);
  const tasks = await listStudentTasks(session, readQuery(request, tasksQuerySchema));
  return reply(tasks satisfies z.infer<typeof tasksResponseSchema>, { session });
});
