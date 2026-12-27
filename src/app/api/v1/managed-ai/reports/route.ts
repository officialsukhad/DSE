import { pageQuerySchema } from "@/contracts/api";
import type { aiReportsResponseSchema } from "@/contracts/assistant";
import { listAiReports } from "@/server/ai/managed";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-ai/reports", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listAiReports(session, query)) satisfies z.infer<typeof aiReportsResponseSchema>, { session });
});
