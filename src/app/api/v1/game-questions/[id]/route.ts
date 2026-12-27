import type { GameQuestionContent } from "@/contracts/daily-game";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readGameQuestion } from "@/server/learning/games";

export const GET = apiRoute("GET /api/v1/game-questions/[id]", async (request) => {
  const session = await requirePermission(request, "game.edit", "game.approve");
  return reply((await readGameQuestion(session, pathId(request))) satisfies GameQuestionContent, { session });
});
