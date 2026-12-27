import { localeQuerySchema } from "@/contracts/catalogue";
import { selfCheckRequestSchema, type StudentTask } from "@/contracts/marking";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { ApiError } from "@/server/http/api-error";
import { apiRoute } from "@/server/http/api-route";
import { pathId, pathPart } from "@/server/http/path";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { checkOwnWork } from "@/server/learning/written-work";

export const PUT = apiRoute("PUT /api/v1/tasks/[id]/versions/[number]/self-check", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  const check = await readBody(request, selfCheckRequestSchema);
  const number = pathPart(request, 1);
  if (!/^[1-9]\d{0,3}$/.test(number)) throw new ApiError("NOT_FOUND");
  const task = await checkOwnWork(session, { taskId: pathId(request, 3), number: Number(number), check, locale });
  return reply(task satisfies StudentTask, { session });
});
