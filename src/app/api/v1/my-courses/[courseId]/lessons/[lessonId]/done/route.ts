import { lessonDoneRequestSchema } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { markLesson } from "@/server/learning/lessons";

export const PUT = apiRoute("PUT /api/v1/my-courses/[courseId]/lessons/[lessonId]/done", async (request) => {
  const session = await requireStudent(request);
  const { isDone } = await readBody(request, lessonDoneRequestSchema);
  await markLesson(session, pathId(request, 3), pathId(request, 1), isDone);
  return reply(null, { session });
});
