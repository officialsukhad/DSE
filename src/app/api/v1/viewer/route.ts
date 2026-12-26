import type { z } from "zod";
import type { currentViewerResponseSchema } from "@/contracts/viewer";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { findSession } from "@/server/identity/session";

/** Who is signed in, and which sign-in step is next. */
export const GET = apiRoute("GET /api/v1/viewer", async (request) => {
  const session = await findSession(request.headers, { renew: true });
  return reply({ viewer: session?.viewer ?? null } satisfies z.infer<typeof currentViewerResponseSchema>, { session });
});
