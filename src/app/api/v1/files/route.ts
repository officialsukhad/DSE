import type { z } from "zod";
import { newFileRequestSchema, type FilePurpose, type newFileResponseSchema } from "@/contracts/materials";
import type { Permission } from "@/contracts/permissions";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { startFile } from "@/server/files/files";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { ApiError } from "@/server/http/api-error";
import { reply } from "@/server/http/reply";
import { holds, requireReady } from "@/server/identity/session";
import { limitUses } from "@/server/limits/attempts";
import { filesSent } from "@/server/limits/limits";

/** What a purpose needs. Null for a student. */
const needs: Record<FilePurpose, Permission | null> = {
  document: "course.edit",
  questionPicture: "course.edit",
  taskFile: "course.edit",
  questionImport: "bankQuestion.import",
  studentWork: null,
  doubtPicture: null,
  sitePicture: "media.manage",
  settlementStatement: "settlement.manage",
  shopifyOrders: "migration.run",
};

/** Says what is coming. The reply has the address to send it to. */
export const POST = apiRoute("POST /api/v1/files", async (request) => {
  const session = await requireReady(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, newFileRequestSchema);
  const permission = needs[body.purpose];
  if (!permission) await requireStudent(request);
  else if (!holds(session, permission)) throw new ApiError("ACTION_FORBIDDEN");
  const started = await limitUses(filesSent(session.personId), () => startFile(session, body, key));
  return reply(started satisfies z.infer<typeof newFileResponseSchema>, { status: 201, session });
});
