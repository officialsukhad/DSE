import { gameQuestionsQuerySchema, offerQuestionsRequestSchema, type gameQuestionsResponseSchema } from "@/contracts/daily-game";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listGameQuestions, offerQuestions } from "@/server/learning/games";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/game-questions", async (request) => {
  const session = await requirePermission(request, "game.edit", "game.approve");
  const query = readQuery(request, gameQuestionsQuerySchema);
  return reply((await listGameQuestions(session, query)) satisfies z.infer<typeof gameQuestionsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/game-questions", async (request) => {
  const session = await requirePermission(request, "game.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, offerQuestionsRequestSchema);
  await offerQuestions(session, body, key);
  return reply(null, { session });
});
