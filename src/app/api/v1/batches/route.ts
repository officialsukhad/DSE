import type { z } from "zod";
import { batchQuerySchema, type batchesResponseSchema } from "@/contracts/catalogue";
import { listBatches } from "@/server/catalogue/courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** Batches of public courses that have not started, soonest first. */
export const GET = apiRoute("GET /api/v1/batches", async (request) => {
  const query = readQuery(request, batchQuerySchema);
  return reply((await listBatches(query)) satisfies z.infer<typeof batchesResponseSchema>);
});
