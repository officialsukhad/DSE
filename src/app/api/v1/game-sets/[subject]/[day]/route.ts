import { saveGameSetRequestSchema, type GameSet } from "@/contracts/daily-game";
import { apiRoute } from "@/server/http/api-route";
import { pathDay, pathPart } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveGameSet } from "@/server/learning/games";

export const PUT = apiRoute("PUT /api/v1/game-sets/[subject]/[day]", async (request) => {
  const session = await requirePermission(request, "game.edit");
  const body = await readBody(request, saveGameSetRequestSchema);
  return reply((await saveGameSet(session, pathPart(request, 1), pathDay(request), body)) satisfies GameSet, { session });
});
