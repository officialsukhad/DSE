import { programmesQuerySchema, type programmesResponseSchema } from "@/contracts/jupas";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listProgrammes } from "@/server/planning/jupas";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/jupas/programmes", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, programmesQuerySchema);
  return reply((await listProgrammes(session, query)) satisfies z.infer<typeof programmesResponseSchema>, { session });
});
