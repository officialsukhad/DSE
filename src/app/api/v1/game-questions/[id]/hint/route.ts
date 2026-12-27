import { saveHintRequestSchema, type GameQuestion } from "@/contracts/daily-game";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveHint } from "@/server/learning/games";

export const PUT = apiRoute("PUT /api/v1/game-questions/[id]/hint", async (request) => {
  const session = await requirePermission(request, "game.edit");
  const body = await readBody(request, saveHintRequestSchema);
  return reply((await saveHint(session, pathId(request, 1), body)) satisfies GameQuestion, { session });
});
