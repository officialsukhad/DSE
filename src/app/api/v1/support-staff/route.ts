import { pageQuerySchema } from "@/contracts/api";
import type { supportStaffResponseSchema } from "@/contracts/support-desk";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listSupportStaff } from "@/server/support/cases";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/support-staff", async (request) => {
  const session = await requirePermission(request, "ticket.reply");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listSupportStaff(session, query)) satisfies z.infer<typeof supportStaffResponseSchema>, { session });
});
