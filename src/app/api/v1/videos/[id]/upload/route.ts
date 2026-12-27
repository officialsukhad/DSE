import type { videoUploadResponseSchema } from "@/contracts/materials";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { limitUses } from "@/server/limits/attempts";
import { videosSent } from "@/server/limits/limits";
import { startUpload } from "@/server/videos/videos";
import type { z } from "zod";

/** Starts an upload that broke off or failed again. */
export const POST = apiRoute("POST /api/v1/videos/[id]/upload", async (request) => {
  const session = await requirePermission(request, "video.manage");
  readIdempotencyKey(request);
  const started = await limitUses(videosSent(session.personId), () => startUpload(session, pathId(request, 1)));
  return reply(started satisfies z.infer<typeof videoUploadResponseSchema>, { session });
});
