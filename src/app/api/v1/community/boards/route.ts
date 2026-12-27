import type { boardsResponseSchema } from "@/contracts/community";
import { listBoards } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/community/boards", async (request) => {
  const session = await requireReady(request);
  return reply((await listBoards(session)) satisfies z.infer<typeof boardsResponseSchema>, { session });
});
