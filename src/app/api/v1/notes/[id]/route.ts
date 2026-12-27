import { localeQuerySchema } from "@/contracts/catalogue";
import { saveNoteRequestSchema, type Note } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { deleteNote, readNote, saveNote } from "@/server/learning/notes";

export const GET = apiRoute("GET /api/v1/notes/[id]", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readNote(session, pathId(request), locale)) satisfies Note, { session });
});

export const PUT = apiRoute("PUT /api/v1/notes/[id]", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  const body = await readBody(request, saveNoteRequestSchema, { maximumBytes: 64 * 1024 });
  return reply((await saveNote(session, pathId(request), body, locale)) satisfies Note, { session });
});

/** Also when it is gone already. */
export const DELETE = apiRoute("DELETE /api/v1/notes/[id]", async (request) => {
  const session = await requireStudent(request);
  await deleteNote(session, pathId(request));
  return reply(null, { session });
});
