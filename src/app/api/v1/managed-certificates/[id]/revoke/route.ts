import { revokeCertificateRequestSchema, type ManagedCertificate } from "@/contracts/certificates";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission, requireProof } from "@/server/identity/session";
import { revokeCertificate } from "@/server/planning/certificates";

export const POST = apiRoute("POST /api/v1/managed-certificates/[id]/revoke", async (request) => {
  const session = await requirePermission(request, "certificate.revoke");
  requireProof(session);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, revokeCertificateRequestSchema);
  return reply((await revokeCertificate(session, pathId(request, 1), body, key)) satisfies ManagedCertificate, { session });
});
