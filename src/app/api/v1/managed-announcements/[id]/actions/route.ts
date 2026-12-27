import { announcementActionRequestSchema, type ManagedAnnouncement } from "@/contracts/campaigns";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnAnnouncement } from "@/server/operations/announcements";

export const POST = apiRoute("POST /api/v1/managed-announcements/[id]/actions", async (request) => {
  const session = await requirePermission(request, "announcement.send");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, announcementActionRequestSchema);
  return reply((await actOnAnnouncement(session, pathId(request, 1), body, key)) satisfies ManagedAnnouncement, { session });
});
