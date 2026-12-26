import { managedPaymentsQuerySchema, type managedPaymentsResponseSchema } from "@/contracts/commerce-staff";
import { listManagedPayments } from "@/server/commerce/managed-orders";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { limitUses } from "@/server/limits/attempts";
import { staffSearches } from "@/server/limits/limits";
import type { z } from "zod";

/** Every try at paying, for Finance and Super admins. */
export const GET = apiRoute("GET /api/v1/managed-payments", async (request) => {
  const session = await requirePermission(request, "payment.view");
  const query = readQuery(request, managedPaymentsQuerySchema);
  const list = () => listManagedPayments(session, query);
  const page = query.q ? await limitUses(staffSearches(session.personId), list) : await list();
  return reply(page satisfies z.infer<typeof managedPaymentsResponseSchema>, { session });
});
