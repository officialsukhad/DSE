import { type AlertRecipients, alertRecipientsRequestSchema } from "@/contracts/monitoring";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { choosePeople, readPeople } from "@/server/monitoring/health";

export const GET = apiRoute("GET /api/v1/alert-recipients", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  return reply((await readPeople(session)) satisfies AlertRecipients, { session });
});

export const PUT = apiRoute("PUT /api/v1/alert-recipients", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  const body = await readBody(request, alertRecipientsRequestSchema);
  return reply((await choosePeople(session, body)) satisfies AlertRecipients, { session });
});
