import type { z } from "zod";
import { progressRequestSchema, type progressResponseSchema } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { reportPlayback } from "@/server/learning/playback";

export const PUT = apiRoute("PUT /api/v1/playbacks/[id]/progress", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, progressRequestSchema);
  return reply((await reportPlayback(session, pathId(request, 1), body)) satisfies z.infer<typeof progressResponseSchema>, { session });
});
