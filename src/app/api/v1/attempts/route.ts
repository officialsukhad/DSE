import { attemptsQuerySchema, startAttemptRequestSchema, type Attempt, type attemptsResponseSchema } from "@/contracts/assessment";
import { localeQuerySchema } from "@/contracts/catalogue";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listAttempts, startAttempt } from "@/server/learning/attempts";
import { limitUses } from "@/server/limits/attempts";
import { attemptsStarted } from "@/server/limits/limits";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/attempts", async (request) => {
  const session = await requireStudent(request);
  const attempts = await listAttempts(session, readQuery(request, attemptsQuerySchema));
  return reply(attempts satisfies z.infer<typeof attemptsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/attempts", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, startAttemptRequestSchema);
  const attempt = await limitUses(attemptsStarted(session.personId), () => startAttempt(session, body, key, locale));
  return reply(attempt satisfies Attempt, { status: 201, session });
});
