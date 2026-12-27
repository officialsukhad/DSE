import { pageQuerySchema } from "@/contracts/api";
import type { postHistoryResponseSchema } from "@/contracts/community";
import { listPostHistory } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/community/posts/[id]/history", async (request) => {
  const session = await requireReady(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listPostHistory(session, pathId(request, 1), query)) satisfies z.infer<typeof postHistoryResponseSchema>, { session });
});
