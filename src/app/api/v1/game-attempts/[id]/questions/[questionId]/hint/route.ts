import { localeQuerySchema } from "@/contracts/catalogue";
import type { gameHintResponseSchema } from "@/contracts/daily-game";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { openHint } from "@/server/learning/games";
import type { z } from "zod";

export const POST = apiRoute("POST /api/v1/game-attempts/[id]/questions/[questionId]/hint", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, localeQuerySchema);
  return reply((await openHint(session, pathId(request, 3), pathId(request, 1), query.locale)) satisfies z.infer<typeof gameHintResponseSchema>, { session });
});
