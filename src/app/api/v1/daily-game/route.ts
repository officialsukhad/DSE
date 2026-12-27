import { localeQuerySchema } from "@/contracts/catalogue";
import type { DailyGame } from "@/contracts/daily-game";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readDailyGame } from "@/server/learning/games";

export const GET = apiRoute("GET /api/v1/daily-game", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, localeQuerySchema);
  return reply((await readDailyGame(session, query.locale)) satisfies DailyGame, { session });
});
