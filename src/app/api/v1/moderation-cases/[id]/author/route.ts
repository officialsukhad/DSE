import { revealAuthorRequestSchema, type revealAuthorResponseSchema } from "@/contracts/community";
import { revealAuthor } from "@/server/community/moderation";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission, requireProof } from "@/server/identity/session";
import type { z } from "zod";

export const POST = apiRoute("POST /api/v1/moderation-cases/[id]/author", async (request) => {
  const session = await requirePermission(request, "learner.view");
  requireProof(session);
  const body = await readBody(request, revealAuthorRequestSchema);
  return reply((await revealAuthor(session, pathId(request, 1), body.reason)) satisfies z.infer<typeof revealAuthorResponseSchema>, { session });
});
