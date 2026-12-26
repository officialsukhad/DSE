import type { foldersResponseSchema } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { listFolders } from "@/server/learning/notes";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/note-folders", async (request) => {
  const session = await requireStudent(request);
  return reply((await listFolders(session)) satisfies z.infer<typeof foldersResponseSchema>, { session });
});
