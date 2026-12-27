import { examDatesQuerySchema, type ExamDates } from "@/contracts/planner";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import { listExamDates } from "@/server/planning/releases";

export const GET = apiRoute("GET /api/v1/exam-dates", async (request) => {
  const session = await requireReady(request);
  const query = readQuery(request, examDatesQuerySchema);
  return reply((await listExamDates(session, query)) satisfies ExamDates, { session });
});
