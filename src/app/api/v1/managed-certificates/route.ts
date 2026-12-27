import { managedCertificatesQuerySchema, type managedCertificatesResponseSchema } from "@/contracts/certificates";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listManagedCertificates } from "@/server/planning/certificates";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-certificates", async (request) => {
  const session = await requirePermission(request, "certificate.revoke");
  const query = readQuery(request, managedCertificatesQuerySchema);
  return reply((await listManagedCertificates(session, query)) satisfies z.infer<typeof managedCertificatesResponseSchema>, { session });
});
