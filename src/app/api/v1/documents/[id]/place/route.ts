import { documentPlaceRequestSchema } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { keepPlace } from "@/server/learning/reading";

export const PUT = apiRoute("PUT /api/v1/documents/[id]/place", async (request) => {
  const session = await requireStudent(request);
  await keepPlace(session, pathId(request, 1), await readBody(request, documentPlaceRequestSchema));
  return reply(null, { session });
});
