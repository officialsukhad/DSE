import type { FileRecord } from "@/contracts/materials";
import { readFile } from "@/server/files/files";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/files/[id]", async (request) => {
  const session = await requireReady(request);
  return reply((await readFile(session, pathId(request))) satisfies FileRecord, { session });
});
