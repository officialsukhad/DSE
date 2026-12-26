import type { z } from "zod";
import { publicListQuerySchema, type tutorsResponseSchema } from "@/contracts/site-content";
import { listTutors } from "@/server/catalogue/site-content";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** The published tutor profiles, in the order staff chose. */
export const GET = apiRoute("GET /api/v1/tutors", async (request) => {
  const query = readQuery(request, publicListQuerySchema);
  return reply((await listTutors(query)) satisfies z.infer<typeof tutorsResponseSchema>);
});
