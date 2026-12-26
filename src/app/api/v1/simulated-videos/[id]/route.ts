import { ApiError } from "@/server/http/api-error";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { videoCompany } from "@/server/videos/company";
import { playSimulatedVideo } from "@/server/videos/simulated";

/** The made-up video company's player. Its address is signed and ends by itself, so it asks nobody to sign in. */
export const GET = apiRoute("GET /api/v1/simulated-videos/[id]", async (request) => {
  if (videoCompany()?.name !== "simulated") throw new ApiError("NOT_FOUND");
  return playSimulatedVideo(pathId(request), request);
});
