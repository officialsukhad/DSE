import { pageQuerySchema } from "@/contracts/api";
import { issueCertificateRequestSchema, type Certificate, type certificatesResponseSchema } from "@/contracts/certificates";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { issueCertificate, listCertificates } from "@/server/planning/certificates";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/certificates", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listCertificates(session, query)) satisfies z.infer<typeof certificatesResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/certificates", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, issueCertificateRequestSchema);
  return reply((await issueCertificate(session, body.courseId, key)) satisfies Certificate, { status: 201, session });
});
