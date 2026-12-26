import {
  createCourseRequestSchema,
  managedCoursesQuerySchema,
  type ManagedCourse,
  type managedCoursesResponseSchema,
} from "@/contracts/publishing";
import { ApiError } from "@/server/http/api-error";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { holds, requirePermission } from "@/server/identity/session";
import { createCourse, listManagedCourses } from "@/server/publishing/courses";
import type { z } from "zod";

/** A tutor's own courses, or every course for whoever approves them. */
export const GET = apiRoute("GET /api/v1/managed-courses", async (request) => {
  const session = await requirePermission(request, "course.edit", "course.approve");
  const query = readQuery(request, managedCoursesQuerySchema);
  if (!holds(session, query.view === "own" ? "course.edit" : "course.approve")) throw new ApiError("FORBIDDEN");
  const page = await listManagedCourses(session, query);
  return reply(page satisfies z.infer<typeof managedCoursesResponseSchema>, { session });
});

/** Starts a course with an empty draft. */
export const POST = apiRoute("POST /api/v1/managed-courses", async (request) => {
  const session = await requirePermission(request, "course.create");
  const key = readIdempotencyKey(request);
  const course = await createCourse(session, await readBody(request, createCourseRequestSchema), key);
  return reply(course satisfies ManagedCourse, { status: 201, session });
});
