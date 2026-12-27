import { saveFlashcardRequestSchema, type Flashcard } from "@/contracts/assessment";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { deleteCard, saveCard } from "@/server/learning/flashcards";

export const PUT = apiRoute("PUT /api/v1/flashcards/[id]", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, saveFlashcardRequestSchema);
  return reply((await saveCard(session, pathId(request), body)) satisfies Flashcard, { session });
});

/** Also when it is gone already. */
export const DELETE = apiRoute("DELETE /api/v1/flashcards/[id]", async (request) => {
  const session = await requireStudent(request);
  await deleteCard(session, pathId(request));
  return reply(null, { session });
});
