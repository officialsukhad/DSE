import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { receiveWake } from "@/server/jobs/run";

/**
 * Where the queue wakes the server to do what waits. It sends no `Origin`, so its signature takes the place of that
 * check. Any answer but a success makes it try again later.
 */
export const POST = apiRoute(
  "POST /api/v1/jobs",
  async (request) => {
    await receiveWake(request);
    return reply(null);
  },
  { isSigned: true },
);
