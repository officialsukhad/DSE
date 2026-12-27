import { saveAnnouncementRequestSchema, type ManagedAnnouncement } from "@/contracts/campaigns";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveAnnouncement } from "@/server/operations/announcements";

export const PUT = apiRoute("PUT /api/v1/managed-announcements/[id]", async (request) => {
  const session = await requirePermission(request, "announcement.send");
  const body = await readBody(request, saveAnnouncementRequestSchema);
  return reply((await saveAnnouncement(session, pathId(request), body)) satisfies ManagedAnnouncement, { session });
});
