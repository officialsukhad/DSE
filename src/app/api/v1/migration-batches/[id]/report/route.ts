import { disposition } from "@/server/files/files";
import { readReport } from "@/server/former-shop/migration";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { limitUses } from "@/server/limits/attempts";
import { filesTaken } from "@/server/limits/limits";

/** The reply is the file itself. It has no address and no name. */
export const GET = apiRoute("GET /api/v1/migration-batches/[id]/report", async (request) => {
  const session = await requirePermission(request, "migration.run");
  const { name, text } = await limitUses(filesTaken(session.personId), () => readReport(session, pathId(request, 1)));
  const file = new Response(text, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": disposition(true, name), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
  for (const cookie of reply(null, { session }).headers.getSetCookie()) file.headers.append("Set-Cookie", cookie);
  return file;
});
