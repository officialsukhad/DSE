import type { CertificateCheck } from "@/contracts/certificates";
import { apiRoute } from "@/server/http/api-route";
import { pathPart } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { networkOf } from "@/server/limits/network";
import { checkCertificate } from "@/server/planning/certificates";

export const GET = apiRoute("GET /api/v1/certificate-checks/[code]", async (request) => {
  return reply((await checkCertificate(pathPart(request), networkOf(request.headers))) satisfies CertificateCheck);
});
