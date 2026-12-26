import { rateFlashcardRequestSchema, type Flashcard } from "@/contracts/assessment";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { rateCard } from "@/server/learning/flashcards";

export const POST = apiRoute("POST /api/v1/flashcards/[id]/ratings", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, rateFlashcardRequestSchema);
  return reply((await rateCard(session, pathId(request, 1), body, key)) satisfies Flashcard, { session });
});
