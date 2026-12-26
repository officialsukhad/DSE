import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import { maximumSaved, type savedCoursesResponseSchema, type wishlistQuerySchema, type wishlistResponseSchema } from "../../contracts/catalogue";
import { isSelling } from "../commerce/rules";
import { asPerson } from "../database/access";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requireReady, type Session } from "../identity/session";
import { summaryColumns, toSummary, type SummaryRow } from "./course-summary";

/** A student's own wishlist and waitlist. Row rules show and change only their own. Never cache any of this. */
type List = "wishlist" | "waitlist";

/** For everyone else, even a tutor, there is no list. */
export async function requireStudent(request: Request): Promise<Session> {
  const session = await requireReady(request);
  if (!session.viewer.workspaces.includes("student")) throw new ApiError("ACTION_FORBIDDEN");
  return session;
}

/** Which hearts are filled. */
export function readSavedCourses({ personId }: Session): Promise<z.infer<typeof savedCoursesResponseSchema>> {
  return asPerson(personId, async (transaction) => {
    const { rows } = await sql<{ list: List; courseId: string }>`
      select saved.list, saved.course_id
      from app.saved_courses saved join app.public_courses courses on courses.id = saved.course_id
      order by saved.saved_at desc, saved.course_id desc
    `.execute(transaction);
    const idsOf = (list: List) => rows.filter((row) => row.list === list).map(({ courseId }) => courseId);
    return { wishlist: idsOf("wishlist"), waitlist: idsOf("waitlist") };
  });
}

/** Last saved first, public courses only. */
export function listWishlist(
  { personId }: Session,
  { locale, cursor, limit }: z.infer<typeof wishlistQuerySchema>,
): Promise<z.infer<typeof wishlistResponseSchema>> {
  const cursors = pageCursors("wishlist");
  const after = cursors.read(cursor);
  return asPerson(personId, async (transaction) => {
    const { rows } = await sql<SummaryRow & { savedAt: Date }>`
      select ${summaryColumns(locale)}, saved.saved_at
      from app.saved_courses saved join app.public_courses c on c.id = saved.course_id
      where saved.list = 'wishlist'
        and ${after ? sql`(saved.saved_at, saved.course_id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by saved.saved_at desc, saved.course_id desc
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ savedAt, id }) => ({ value: savedAt.getTime(), id }), (row) => toSummary(row, locale));
  });
}

/** Saving a course again changes nothing. */
export function saveCourse({ personId }: Session, list: List, courseId: string): Promise<void> {
  return asPerson(personId, async (transaction) => {
    // Two requests at once take turns, so that neither slips past the limit.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`savedCourses:${personId}`}, 0))`.execute(transaction);
    const { rows } = await sql<{ enrolment: string }>`
      select app.course_enrolment(id, ${isSelling()}) as enrolment from app.public_courses where id = ${courseId}
    `.execute(transaction);
    if (!rows[0]) throw new ApiError("NOT_FOUND");
    if (list === "waitlist" && rows[0].enrolment === "open") throw new ApiError("CONFLICT");
    const saved = await transaction.selectFrom("app.savedCourses").select("courseId").where("list", "=", list).execute();
    if (saved.some((row) => row.courseId === courseId)) return;
    if (saved.length >= maximumSaved) throw new ApiError("ACTION_FORBIDDEN");
    await transaction.insertInto("app.savedCourses").values({ personId, list, courseId }).execute();
  });
}

/** Works for a hidden course too, and for one that was never saved. */
export async function removeCourse({ personId }: Session, list: List, courseId: string): Promise<void> {
  await asPerson(personId, (transaction) =>
    transaction.deleteFrom("app.savedCourses").where("list", "=", list).where("courseId", "=", courseId).execute(),
  );
}
