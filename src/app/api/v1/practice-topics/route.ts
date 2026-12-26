import { localeQuerySchema } from "@/contracts/catalogue";
import type { practiceTopicsResponseSchema } from "@/contracts/assessment";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listPracticeTopics } from "@/server/learning/attempts";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/practice-topics", async (request) => {
  const session = await requireStudent(request);
  const topics = await listPracticeTopics(session, readQuery(request, localeQuerySchema).locale);
  return reply(topics satisfies z.infer<typeof practiceTopicsResponseSchema>, { session });
});
