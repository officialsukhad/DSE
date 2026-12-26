import type { z } from "zod";
import { contentQuerySchema, createContentRequestSchema, type ContentItem, type ContentKind, type contentListSchema } from "@/contracts/publishing";
import { ApiError } from "@/server/http/api-error";
import { apiRoute } from "@/server/http/api-route";
import { pathPart } from "@/server/http/path";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { draftBytes } from "@/server/publishing/draft-size";
import { createContent, listContent, requireContentAccess } from "@/server/publishing/site-content";

/** The items of one kind, with titles only. A tutor may read the published tutor profiles, for the course form. */
export const GET = apiRoute("GET /api/v1/site-content/[kind]", async (request) => {
  const part = pathPart(request);
  const { session, kind } = await requireContentAccess(request, part, { alsoReads: part === "tutors" ? "course.edit" : undefined });
  const page = await listContent(session, kind, readQuery(request, contentQuerySchema));
  return reply(page satisfies z.infer<typeof contentListSchema>, { session });
});

/** Adds an item, as a draft. */
export const POST = apiRoute("POST /api/v1/site-content/[kind]", async (request) => {
  const { session, kind } = await requireContentAccess(request, pathPart(request));
  if (kind === "pages") throw new ApiError("ACTION_FORBIDDEN");
  const key = readIdempotencyKey(request);
  const { content } = await readBody(request, createContentRequestSchema(kind), { maximumBytes: draftBytes });
  const item = await createContent(session, kind, content, key);
  return reply(item satisfies ContentItem<ContentKind>, { status: 201, session });
});
