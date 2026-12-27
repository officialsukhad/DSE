import type { Announcement } from "@/contracts/campaigns";
import { localeQuerySchema } from "@/contracts/catalogue";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";
import { readAnnouncement } from "@/server/operations/announcements";

export const GET = apiRoute("GET /api/v1/announcements/[id]", async (request) => {
  const session = await requireReady(request);
  const query = readQuery(request, localeQuerySchema);
  return reply((await readAnnouncement(session, pathId(request), query.locale)) satisfies Announcement, { session });
});
