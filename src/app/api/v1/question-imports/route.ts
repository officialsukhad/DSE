import { pageQuerySchema } from "@/contracts/api";
import { startImportRequestSchema, type QuestionImport, type questionImportsResponseSchema } from "@/contracts/assessment";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listImports, startImport } from "@/server/learning/imports";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/question-imports", async (request) => {
  const session = await requirePermission(request, "bankQuestion.import");
  const imports = await listImports(session, readQuery(request, pageQuerySchema));
  return reply(imports satisfies z.infer<typeof questionImportsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/question-imports", async (request) => {
  const session = await requirePermission(request, "bankQuestion.import");
  const key = readIdempotencyKey(request);
  const { fileId } = await readBody(request, startImportRequestSchema);
  return reply((await startImport(session, fileId, key)) satisfies QuestionImport, { status: 201, session });
});
