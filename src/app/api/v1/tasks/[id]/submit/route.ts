import { localeQuerySchema } from "@/contracts/catalogue";
import { submitWorkRequestSchema, type StudentTask } from "@/contracts/marking";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { submitWork } from "@/server/learning/written-work";

export const POST = apiRoute("POST /api/v1/tasks/[id]/submit", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  const key = readIdempotencyKey(request);
  const { revision } = await readBody(request, submitWorkRequestSchema);
  return reply((await submitWork(session, pathId(request, 1), revision, key, locale)) satisfies StudentTask, { session });
});
