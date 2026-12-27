import type { DataRequest } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import { withdrawDataRequest } from "@/server/operations/personal-data";

export const POST = apiRoute("POST /api/v1/data-requests/[id]/withdraw", async (request) => {
  const session = await requireReady(request);
  return reply((await withdrawDataRequest(session, pathId(request, 1))) satisfies DataRequest, { session });
});
