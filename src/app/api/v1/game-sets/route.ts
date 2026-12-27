import { gameSetsQuerySchema, type gameSetsResponseSchema } from "@/contracts/daily-game";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listGameSets } from "@/server/learning/games";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/game-sets", async (request) => {
  const session = await requirePermission(request, "game.approve");
  const query = readQuery(request, gameSetsQuerySchema);
  return reply((await listGameSets(session, query)) satisfies z.infer<typeof gameSetsResponseSchema>, { session });
});
