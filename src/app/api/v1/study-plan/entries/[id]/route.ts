import { removeEntryQuerySchema, saveEntryRequestSchema, type PlanEntry } from "@/contracts/planner";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { removeEntry, saveEntry } from "@/server/planning/plan";

export const PUT = apiRoute("PUT /api/v1/study-plan/entries/[id]", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, saveEntryRequestSchema);
  return reply((await saveEntry(session, pathId(request), body)) satisfies PlanEntry, { session });
});

export const DELETE = apiRoute("DELETE /api/v1/study-plan/entries/[id]", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, removeEntryQuerySchema);
  await removeEntry(session, pathId(request), query.version);
  return reply(null, { session });
});
