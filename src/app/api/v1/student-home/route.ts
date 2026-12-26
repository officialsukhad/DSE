import { localeQuerySchema } from "@/contracts/catalogue";
import type { StudentHome } from "@/contracts/learning";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readStudentHome } from "@/server/learning/home";

export const GET = apiRoute("GET /api/v1/student-home", async (request) => {
  const session = await requireStudent(request);
  const { locale } = readQuery(request, localeQuerySchema);
  return reply((await readStudentHome(session, locale)) satisfies StudentHome, { session });
});
