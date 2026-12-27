import { receiveBytes } from "@/server/files/files";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

/** Where a page sends a file while the storage is a folder on this computer. The page learns the address from `POST /files`. */
export const PUT = apiRoute("PUT /api/v1/files/[id]/bytes", async (request) => {
  const session = await requireReady(request);
  await receiveBytes(session, pathId(request, 1), request);
  return reply(null, { session });
});
