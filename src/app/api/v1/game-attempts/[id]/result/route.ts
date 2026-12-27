import { localeQuerySchema } from "@/contracts/catalogue";
import type { GameResult } from "@/contracts/daily-game";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readGameResult } from "@/server/learning/games";

export const GET = apiRoute("GET /api/v1/game-attempts/[id]/result", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, localeQuerySchema);
  return reply((await readGameResult(session, pathId(request, 1), query.locale)) satisfies GameResult, { session });
});
