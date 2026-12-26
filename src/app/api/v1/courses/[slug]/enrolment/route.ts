import type { CourseEnrolment } from "@/contracts/commerce";
import { readEnrolment } from "@/server/commerce/enrolment";
import { apiRoute } from "@/server/http/api-route";
import { pathSlug } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { limitUses } from "@/server/limits/attempts";
import { enrolmentReads } from "@/server/limits/limits";
import { networkOf } from "@/server/limits/network";

/** Places left now. The public pages can be five minutes old, so a course page asks this once when it opens. */
export const GET = apiRoute("GET /api/v1/courses/[slug]/enrolment", async (request) =>
  reply((await limitUses(enrolmentReads(networkOf(request.headers)), () => readEnrolment(pathSlug(request, 1)))) satisfies CourseEnrolment),
);
