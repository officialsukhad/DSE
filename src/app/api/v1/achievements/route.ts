import type { Achievements } from "@/contracts/certificates";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { listAchievements } from "@/server/planning/certificates";

export const GET = apiRoute("GET /api/v1/achievements", async (request) => {
  const session = await requireStudent(request);
  return reply((await listAchievements(session)) satisfies Achievements, { session });
});
