import { saveProfileRequestSchema, type CommunityProfile } from "@/contracts/community";
import { readProfile, saveProfile } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/community/profile", async (request) => {
  const session = await requireReady(request);
  return reply((await readProfile(session)) satisfies CommunityProfile, { session });
});

export const PUT = apiRoute("PUT /api/v1/community/profile", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, saveProfileRequestSchema);
  return reply((await saveProfile(session, body)) satisfies CommunityProfile, { session });
});
