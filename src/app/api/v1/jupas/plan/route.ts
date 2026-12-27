import { saveJupasPlanRequestSchema, type JupasPlan } from "@/contracts/jupas";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readJupasPlan, saveJupasPlan } from "@/server/planning/jupas";

export const GET = apiRoute("GET /api/v1/jupas/plan", async (request) => {
  const session = await requireStudent(request);
  return reply((await readJupasPlan(session)) satisfies JupasPlan, { session });
});

export const PUT = apiRoute("PUT /api/v1/jupas/plan", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, saveJupasPlanRequestSchema);
  return reply((await saveJupasPlan(session, body)) satisfies JupasPlan, { session });
});
