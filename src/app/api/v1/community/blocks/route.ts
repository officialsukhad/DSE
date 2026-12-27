import { pageQuerySchema } from "@/contracts/api";
import type { blocksResponseSchema } from "@/contracts/community";
import { listBlocks } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/community/blocks", async (request) => {
  const session = await requireReady(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listBlocks(session, query)) satisfies z.infer<typeof blocksResponseSchema>, { session });
});
