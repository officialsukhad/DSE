import { saveWorkRequestSchema, type savedWorkSchema } from "@/contracts/marking";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { saveWork } from "@/server/learning/written-work";
import type { z } from "zod";

export const PUT = apiRoute("PUT /api/v1/tasks/[id]/draft", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, saveWorkRequestSchema, { maximumBytes: 256 * 1024 });
  return reply((await saveWork(session, pathId(request, 1), body)) satisfies z.infer<typeof savedWorkSchema>, { session });
});
