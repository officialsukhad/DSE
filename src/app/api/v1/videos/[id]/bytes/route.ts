import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { receiveVideo } from "@/server/videos/videos";

/** Where a page sends a video while the video company is made up. The page learns the address from `POST /videos`. */
export const PUT = apiRoute("PUT /api/v1/videos/[id]/bytes", async (request) => {
  const session = await requirePermission(request, "video.manage");
  await receiveVideo(session, pathId(request, 1), request);
  return reply(null, { session });
});
