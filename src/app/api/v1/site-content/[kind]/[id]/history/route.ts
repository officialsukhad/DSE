import type { z } from "zod";
import { pageQuerySchema } from "@/contracts/api";
import type { contentHistoryResponseSchema } from "@/contracts/publishing";
import { apiRoute } from "@/server/http/api-route";
import { pathId, pathPart } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listContentHistory, requireContentAccess } from "@/server/publishing/site-content";

/** Every version of an item that was ever public. */
export const GET = apiRoute("GET /api/v1/site-content/[kind]/[id]/history", async (request) => {
  const { session, kind } = await requireContentAccess(request, pathPart(request, 2));
  const page = await listContentHistory(session, kind, pathId(request, 1), readQuery(request, pageQuerySchema));
  return reply(page satisfies z.infer<typeof contentHistoryResponseSchema>, { session });
});
