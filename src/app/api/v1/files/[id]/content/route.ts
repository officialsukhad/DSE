import { readContent } from "@/server/files/files";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { requireReady } from "@/server/identity/session";

/** The bytes, for whoever may read them now. */
export const GET = apiRoute("GET /api/v1/files/[id]/content", async (request) => {
  const session = await requireReady(request);
  const response = await readContent(session, pathId(request, 1), request);
  for (const cookie of session.cookies) response.headers.append("Set-Cookie", cookie);
  return response;
});
