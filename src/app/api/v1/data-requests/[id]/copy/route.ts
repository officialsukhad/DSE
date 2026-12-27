import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import { limitUses } from "@/server/limits/attempts";
import { filesTaken } from "@/server/limits/limits";
import { copyHeaders, openCopy } from "@/server/operations/personal-data";

/** The reply is the file itself. */
export const POST = apiRoute("POST /api/v1/data-requests/[id]/copy", async (request) => {
  const session = await requireReady(request);
  const { name, bytes } = await limitUses(filesTaken(session.personId), () => openCopy(session, pathId(request, 1)));
  const file = new Response(new Uint8Array(bytes), { headers: copyHeaders(name) });
  for (const cookie of reply(null, { session }).headers.getSetCookie()) file.headers.append("Set-Cookie", cookie);
  return file;
});
