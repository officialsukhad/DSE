import type { FileRecord } from "@/contracts/materials";
import { completeFile } from "@/server/files/files";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

/** The bytes were sent. A repeat gives the same file, whatever its key is. */
export const POST = apiRoute("POST /api/v1/files/[id]/complete", async (request) => {
  const session = await requireReady(request);
  readIdempotencyKey(request);
  return reply((await completeFile(session, pathId(request, 1))) satisfies FileRecord, { session });
});
