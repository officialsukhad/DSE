import { type LaunchIssue, saveIssueRequestSchema } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveIssue } from "@/server/launch/launch";

export const PUT = apiRoute("PUT /api/v1/launch-issues/[id]", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const body = await readBody(request, saveIssueRequestSchema);
  return reply((await saveIssue(session, pathId(request), body)) satisfies LaunchIssue, { session });
});
