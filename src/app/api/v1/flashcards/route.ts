import { createFlashcardRequestSchema, flashcardsQuerySchema, type Flashcard, type flashcardsResponseSchema } from "@/contracts/assessment";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { createCard, listCards } from "@/server/learning/flashcards";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/flashcards", async (request) => {
  const session = await requireStudent(request);
  const cards = await listCards(session, readQuery(request, flashcardsQuerySchema));
  return reply(cards satisfies z.infer<typeof flashcardsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/flashcards", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createFlashcardRequestSchema);
  return reply((await createCard(session, body, key)) satisfies Flashcard, { status: 201, session });
});
