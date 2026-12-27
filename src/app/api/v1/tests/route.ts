import { testsQuerySchema, type testsResponseSchema } from "@/contracts/assessment";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listTests } from "@/server/learning/attempts";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/tests", async (request) => {
  const session = await requireStudent(request);
  const tests = await listTests(session, readQuery(request, testsQuerySchema));
  return reply(tests satisfies z.infer<typeof testsResponseSchema>, { session });
});
