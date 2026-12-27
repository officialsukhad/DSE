import type { LearningOptions } from "@/contracts/materials";
import { canUploadFiles } from "@/server/files/files";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import { hasStaffHelp } from "@/server/staff-help";
import { canUploadVideos } from "@/server/videos/videos";

/** What this site can do now, so that the pages can hide the rest. */
export const GET = apiRoute("GET /api/v1/learning-options", async (request) => {
  const session = await requireReady(request);
  return reply({ staffHelp: hasStaffHelp(), canUploadFiles: canUploadFiles(), canUploadVideos: canUploadVideos() } satisfies LearningOptions, { session });
});
