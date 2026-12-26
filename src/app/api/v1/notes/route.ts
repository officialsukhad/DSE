import { localeQuerySchema } from "@/contracts/catalogue";
import { createNoteRequestSchema, notesQuerySchema, type Note, type notesResponseSchema } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { createNote, listNotes } from "@/server/learning/notes";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/notes", async (request) => {
  const session = await requireStudent(request);
  const notes = await listNotes(session, readQuery(request, notesQuerySchema));
  return reply(notes satisfies z.infer<typeof notesResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/notes", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createNoteRequestSchema, { maximumBytes: 64 * 1024 });
  return reply((await createNote(session, body, key, locale)) satisfies Note, { status: 201, session });
});
