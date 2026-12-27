import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { receiveVideoMessage } from "@/server/videos/videos";

/**
 * Where the video company tells our server that something changed. It sends no `Origin`, so its signature takes the place
 * of that check. Our server then asks the company, and believes only the answer.
 */
export const POST = apiRoute(
  "POST /api/v1/video-messages",
  async (request) => {
    await receiveVideoMessage(request);
    return reply({ received: true });
  },
  { isSigned: true },
);
