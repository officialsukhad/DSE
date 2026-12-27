import { saveRevisionTaskRequestSchema, type RevisionTask } from "@/contracts/assessment";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { deleteTask, saveTask } from "@/server/learning/revision-tasks";

export const PUT = apiRoute("PUT /api/v1/revision-tasks/[id]", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, saveRevisionTaskRequestSchema);
  return reply((await saveTask(session, pathId(request), body)) satisfies RevisionTask, { session });
});

/** Also when it is gone already. */
export const DELETE = apiRoute("DELETE /api/v1/revision-tasks/[id]", async (request) => {
  const session = await requireStudent(request);
  await deleteTask(session, pathId(request));
  return reply(null, { session });
});
