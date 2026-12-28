import { pageQuerySchema } from "@/contracts/api";
import { addDrillRequestSchema, type Drill, type drillsResponseSchema } from "@/contracts/monitoring";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { addDrill, listDrills } from "@/server/monitoring/health";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/drills", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listDrills(session, query)) satisfies z.infer<typeof drillsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/drills", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, addDrillRequestSchema);
  return reply((await addDrill(session, body, key)) satisfies Drill, { status: 201, session });
});
