import { exportRequestSchema } from "@/contracts/operations";
import { disposition } from "@/server/files/files";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import { limitUses } from "@/server/limits/attempts";
import { filesTaken } from "@/server/limits/limits";
import { exportFile } from "@/server/operations/exports";

/** The reply is the file itself. What someone may take out follows what is in it. */
export const POST = apiRoute("POST /api/v1/exports", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, exportRequestSchema);
  const { name, text } = await limitUses(filesTaken(session.personId), () => exportFile(session, body));
  const file = new Response(text, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": disposition(true, name),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
  for (const cookie of reply(null, { session }).headers.getSetCookie()) file.headers.append("Set-Cookie", cookie);
  return file;
});
