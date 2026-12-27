import type { Result } from "@/contracts/assessment";
import { localeQuerySchema } from "@/contracts/catalogue";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { submitAttempt } from "@/server/learning/attempts";

/** An attempt is submitted once by itself, so the key is only checked. */
export const POST = apiRoute("POST /api/v1/attempts/[id]/submit", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  readIdempotencyKey(request);
  return reply((await submitAttempt(session, pathId(request, 1), locale)) satisfies Result, { session });
});
