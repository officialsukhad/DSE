import { mistakesQuerySchema, type mistakesResponseSchema } from "@/contracts/assessment";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listMistakes } from "@/server/learning/mistakes";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/mistakes", async (request) => {
  const session = await requireStudent(request);
  const mistakes = await listMistakes(session, readQuery(request, mistakesQuerySchema));
  return reply(mistakes satisfies z.infer<typeof mistakesResponseSchema>, { session });
});
