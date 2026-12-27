import { saveFolderRequestSchema, type folderSchema } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { deleteFolder, saveFolder } from "@/server/learning/notes";
import type { z } from "zod";

/** Makes a folder, or renames it. */
export const PUT = apiRoute("PUT /api/v1/note-folders/[id]", async (request) => {
  const session = await requireStudent(request);
  const { name } = await readBody(request, saveFolderRequestSchema);
  return reply((await saveFolder(session, pathId(request), name)) satisfies z.infer<typeof folderSchema>, { session });
});

/** Its notes stay. */
export const DELETE = apiRoute("DELETE /api/v1/note-folders/[id]", async (request) => {
  const session = await requireStudent(request);
  await deleteFolder(session, pathId(request));
  return reply(null, { session });
});
