import { askTutorRequestSchema, type askTutorResponseSchema } from "@/contracts/assistant";
import { askTutor } from "@/server/ai/tutor";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import type { z } from "zod";

export const POST = apiRoute("POST /api/v1/ai-conversations/[id]/messages", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, askTutorRequestSchema);
  return reply((await askTutor(session, pathId(request, 1), body)) satisfies z.infer<typeof askTutorResponseSchema>, { session });
});
