import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { findSession } from "@/server/identity/session";
import { readPicture } from "@/server/operations/media";

/** The bytes. Anyone gets a picture that something public shows. */
export const GET = apiRoute("GET /api/v1/site-media/[id]/picture", async (request) => {
  // A public picture sets no cookie, because it may be kept for others.
  const session = await findSession(request.headers, { renew: false });
  return readPicture(session, pathId(request, 1), request);
});
