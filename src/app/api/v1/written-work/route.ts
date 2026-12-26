import { writtenWorksQuerySchema, type writtenWorksResponseSchema } from "@/contracts/marking";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listWrittenWork } from "@/server/learning/written-work";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/written-work", async (request) => {
  const session = await requireStudent(request);
  const works = await listWrittenWork(session, readQuery(request, writtenWorksQuerySchema));
  return reply(works satisfies z.infer<typeof writtenWorksResponseSchema>, { session });
});
