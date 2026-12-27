import { createEntryRequestSchema, planEntriesQuerySchema, type PlanEntries, type PlanEntry } from "@/contracts/planner";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { createEntry, readEntries } from "@/server/planning/plan";

export const GET = apiRoute("GET /api/v1/study-plan/entries", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, planEntriesQuerySchema);
  return reply((await readEntries(session, query)) satisfies PlanEntries, { session });
});

export const POST = apiRoute("POST /api/v1/study-plan/entries", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createEntryRequestSchema);
  return reply((await createEntry(session, body, key)) satisfies PlanEntry, { status: 201, session });
});
