import { saveVideoRequestSchema, type ManagedVideo } from "@/contracts/materials";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readVideo, saveVideo } from "@/server/videos/videos";

export const GET = apiRoute("GET /api/v1/videos/[id]", async (request) => {
  const session = await requirePermission(request, "video.manage");
  return reply((await readVideo(session, pathId(request))) satisfies ManagedVideo, { session });
});

export const PUT = apiRoute("PUT /api/v1/videos/[id]", async (request) => {
  const session = await requirePermission(request, "video.manage");
  const body = await readBody(request, saveVideoRequestSchema, { maximumBytes: 128 * 1024 });
  return reply((await saveVideo(session, pathId(request), body)) satisfies ManagedVideo, { session });
});
