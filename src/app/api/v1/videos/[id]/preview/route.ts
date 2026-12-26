import type { VideoPreview } from "@/contracts/materials";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { previewVideo } from "@/server/videos/videos";

/** A player for the tutor, and for whoever approves the course that names the video. */
export const POST = apiRoute("POST /api/v1/videos/[id]/preview", async (request) => {
  const session = await requirePermission(request, "video.manage", "course.approve");
  readIdempotencyKey(request);
  return reply((await previewVideo(session, pathId(request, 1))) satisfies VideoPreview, { session });
});
