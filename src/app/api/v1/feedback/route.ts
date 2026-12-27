import { pageQuerySchema } from "@/contracts/api";
import { sendFeedbackRequestSchema, type Feedback, type feedbackResponseSchema } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import { listFeedback, sendFeedback } from "@/server/operations/feedback";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/feedback", async (request) => {
  const session = await requireReady(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listFeedback(session, query)) satisfies z.infer<typeof feedbackResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/feedback", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, sendFeedbackRequestSchema);
  return reply((await sendFeedback(session, body)) satisfies Feedback, { status: 201, session });
});
