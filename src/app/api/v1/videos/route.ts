import { courseItemsQuerySchema, createVideoRequestSchema, type managedVideosResponseSchema, type videoUploadResponseSchema } from "@/contracts/materials";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { limitUses } from "@/server/limits/attempts";
import { videosSent } from "@/server/limits/limits";
import { createVideo, listVideos } from "@/server/videos/videos";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/videos", async (request) => {
  const session = await requirePermission(request, "video.manage");
  const videos = await listVideos(session, readQuery(request, courseItemsQuerySchema));
  return reply(videos satisfies z.infer<typeof managedVideosResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/videos", async (request) => {
  const session = await requirePermission(request, "video.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createVideoRequestSchema);
  const created = await limitUses(videosSent(session.personId), () => createVideo(session, body, key));
  return reply(created satisfies z.infer<typeof videoUploadResponseSchema>, { status: 201, session });
});
