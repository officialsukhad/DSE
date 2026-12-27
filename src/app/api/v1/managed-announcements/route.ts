import { createAnnouncementRequestSchema, managedAnnouncementsQuerySchema, type ManagedAnnouncement, type managedAnnouncementsResponseSchema } from "@/contracts/campaigns";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { createAnnouncement, listAnnouncements } from "@/server/operations/announcements";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-announcements", async (request) => {
  const session = await requirePermission(request, "announcement.send");
  const query = readQuery(request, managedAnnouncementsQuerySchema);
  return reply((await listAnnouncements(session, query)) satisfies z.infer<typeof managedAnnouncementsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/managed-announcements", async (request) => {
  const session = await requirePermission(request, "announcement.send");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createAnnouncementRequestSchema);
  return reply((await createAnnouncement(session, body, key)) satisfies ManagedAnnouncement, { status: 201, session });
});
