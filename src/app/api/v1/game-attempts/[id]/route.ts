import { localeQuerySchema } from "@/contracts/catalogue";
import type { GameAttempt } from "@/contracts/daily-game";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readGame } from "@/server/learning/games";

export const GET = apiRoute("GET /api/v1/game-attempts/[id]", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, localeQuerySchema);
  return reply((await readGame(session, pathId(request), query.locale)) satisfies GameAttempt, { session });
});
