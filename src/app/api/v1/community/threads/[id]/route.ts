import type { Thread } from "@/contracts/community";
import { readThread } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/community/threads/[id]", async (request) => {
  const session = await requireReady(request);
  return reply((await readThread(session, pathId(request))) satisfies Thread, { session });
});
