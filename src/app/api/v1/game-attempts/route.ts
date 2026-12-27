import { localeQuerySchema } from "@/contracts/catalogue";
import { gameHistoryQuerySchema, startGameRequestSchema, type GameAttempt, type gameHistoryResponseSchema } from "@/contracts/daily-game";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listGames, startGame } from "@/server/learning/games";
import type { z } from "zod";

export const POST = apiRoute("POST /api/v1/game-attempts", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, localeQuerySchema);
  const body = await readBody(request, startGameRequestSchema);
  return reply((await startGame(session, body.subject, query.locale)) satisfies GameAttempt, { status: 201, session });
});

export const GET = apiRoute("GET /api/v1/game-attempts", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, gameHistoryQuerySchema);
  return reply((await listGames(session, query)) satisfies z.infer<typeof gameHistoryResponseSchema>, { session });
});
