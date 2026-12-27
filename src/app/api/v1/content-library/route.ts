import { libraryQuerySchema, type libraryResponseSchema } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listLibrary } from "@/server/operations/courses";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/content-library", async (request) => {
  const session = await requirePermission(request, "page.edit");
  const query = readQuery(request, libraryQuerySchema);
  return reply((await listLibrary(session, query)) satisfies z.infer<typeof libraryResponseSchema>, { session });
});
