import { decideQuestionsRequestSchema } from "@/contracts/daily-game";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { decideQuestions } from "@/server/learning/games";

export const POST = apiRoute("POST /api/v1/game-questions/decisions", async (request) => {
  const session = await requirePermission(request, "game.approve");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, decideQuestionsRequestSchema);
  await decideQuestions(session, body, key);
  return reply(null, { session });
});
