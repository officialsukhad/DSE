import "server-only";
import { sql } from "kysely";
import type { CourseEnrolment } from "../../contracts/commerce";
import { asVisitor } from "../database/access";
import { ApiError } from "../http/api-error";
import { isSelling } from "./rules";

/** Whether a course can be bought now, and the places left in its batches. Never cache it. */
export function readEnrolment(slug: string): Promise<CourseEnrolment> {
  return asVisitor(async (database) => {
    // One query, so that the course and its batches always agree.
    const { rows } = await sql<CourseEnrolment>`
      select courses.id as course_id, app.course_enrolment(courses.id, ${isSelling()}) as enrolment, coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', batches.id,
          'enrolment', app.batch_enrolment(batches.id, batches.closes_at, ${isSelling()}),
          'placesLeft', app.places_left(batches.id)
        ) order by batches.starts_at, batches.id)
        from app.public_content batches where batches.kind = 'batches' and batches.course_id = courses.id
      ), '[]') as batches
      from app.public_courses courses where courses.slug = ${slug}
    `.execute(database);
    if (!rows[0]) throw new ApiError("NOT_FOUND");
    return rows[0];
  });
}
