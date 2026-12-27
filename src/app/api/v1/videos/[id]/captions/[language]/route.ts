import { captionsRequestSchema, contentLanguages, type ManagedVideo } from "@/contracts/materials";
import { ApiError } from "@/server/http/api-error";
import { apiRoute } from "@/server/http/api-route";
import { pathId, pathPart } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveCaptions } from "@/server/videos/videos";

function languageOf(request: Request) {
  const language = contentLanguages.find((known) => known === pathPart(request));
  if (!language) throw new ApiError("NOT_FOUND");
  return language;
}

export const PUT = apiRoute("PUT /api/v1/videos/[id]/captions/[language]", async (request) => {
  const session = await requirePermission(request, "video.manage");
  const { vtt } = await readBody(request, captionsRequestSchema, { maximumBytes: 1024 * 1024 });
  return reply((await saveCaptions(session, pathId(request, 2), languageOf(request), vtt)) satisfies ManagedVideo, { session });
});

export const DELETE = apiRoute("DELETE /api/v1/videos/[id]/captions/[language]", async (request) => {
  const session = await requirePermission(request, "video.manage");
  return reply((await saveCaptions(session, pathId(request, 2), languageOf(request), null)) satisfies ManagedVideo, { session });
});
