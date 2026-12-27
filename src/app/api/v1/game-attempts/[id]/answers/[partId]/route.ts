import type { SavedAnswer } from "@/contracts/assessment";
import { saveGameAnswerRequestSchema } from "@/contracts/daily-game";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { saveGameAnswer } from "@/server/learning/games";

export const PUT = apiRoute("PUT /api/v1/game-attempts/[id]/answers/[partId]", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, saveGameAnswerRequestSchema, { maximumBytes: 16 * 1024 });
  return reply((await saveGameAnswer(session, pathId(request, 2), pathId(request), body)) satisfies SavedAnswer, { session });
});
