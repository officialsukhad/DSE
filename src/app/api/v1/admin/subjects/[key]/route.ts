import { saveSubjectRequestSchema, type ManagedSubject } from "@/contracts/publishing";
import { apiRoute } from "@/server/http/api-route";
import { pathPart } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveSubject } from "@/server/publishing/subjects";

/** Renames, hides or orders a subject, and sets its result levels. */
export const PUT = apiRoute("PUT /api/v1/admin/subjects/[key]", async (request) => {
  const session = await requirePermission(request, "category.manage");
  const subject = await saveSubject(session, pathPart(request), await readBody(request, saveSubjectRequestSchema));
  return reply(subject satisfies ManagedSubject, { session });
});
