import type { suggestedCardsResponseSchema } from "@/contracts/assistant";
import { suggestCards } from "@/server/ai/tutor";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import type { z } from "zod";

export const POST = apiRoute("POST /api/v1/ai-messages/[id]/flashcards", async (request) => {
  const session = await requireStudent(request);
  return reply((await suggestCards(session, pathId(request, 1))) satisfies z.infer<typeof suggestedCardsResponseSchema>, { session });
});
