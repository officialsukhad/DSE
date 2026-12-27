import { threadMineRequestSchema, type Thread } from "@/contracts/community";
import { saveThreadMine } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/community/threads/[id]/mine", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, threadMineRequestSchema);
  return reply((await saveThreadMine(session, pathId(request, 1), body)) satisfies Thread, { session });
});
