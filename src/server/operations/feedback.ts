import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type { answerFeedbackRequestSchema, Feedback, feedbackResponseSchema, ManagedFeedback, managedFeedbackQuerySchema, managedFeedbackResponseSchema, sendFeedbackRequestSchema, tutorRatingsResponseSchema } from "../../contracts/requests";
import type { Locale } from "../../i18n/locales";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import type { Session } from "../identity/session";
import { limitUses } from "../limits/attempts";
import { feedbackSent } from "../limits/limits";
import { once } from "../publishing/once";

/** What people tell us about lessons, tutors and the site. It is private, and a rating is never published. */

type Database = Parameters<Parameters<typeof asSignedIn>[1]>[0];
type Row = Omit<Feedback, "at"> & { readonly at: Date };
type ManagedRow = Omit<ManagedFeedback, "at" | "title"> & { readonly at: Date; readonly title: Record<Locale, string> | null };

const toFeedback = ({ id, kind, at, message, stars, state, answer }: Row): Feedback => ({ id, kind, at: at.toISOString(), message, stars, state, answer });
const toManaged = (row: ManagedRow, locale: Locale): ManagedFeedback => ({
  ...toFeedback(row as unknown as Row),
  version: row.version,
  about: row.about,
  title: row.title?.[locale] ?? null,
  studentName: row.studentName,
});

export const sendFeedback = (session: Session, { id, kind, about, message, stars }: z.infer<typeof sendFeedbackRequestSchema>): Promise<Feedback> =>
  limitUses(feedbackSent(session.personId), () => asSignedIn(session, async (transaction) => {
    await sql`select app.send_feedback(${id}, ${kind}, ${JSON.stringify(about)}::jsonb, ${message}, ${stars})`.execute(transaction);
    const { rows } = await sql<Row>`select * from app.my_feedback where id = ${id}`.execute(transaction);
    return toFeedback(rows[0]!);
  }));

export function listFeedback(session: Session, { cursor, limit }: z.infer<typeof pageQuerySchema>): Promise<z.infer<typeof feedbackResponseSchema>> {
  const cursors = pageCursors("feedback");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select * from app.my_feedback where ${after ? sql`(at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`} order by at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ at, id }) => ({ value: at.getTime(), id }), toFeedback);
  });
}

export function listManagedFeedback(session: Session, { locale, kind, state, courseId, cursor, limit }: z.infer<typeof managedFeedbackQuerySchema>): Promise<z.infer<typeof managedFeedbackResponseSchema>> {
  const cursors = pageCursors("managedFeedback", kind, state, courseId);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<ManagedRow>`
      select * from app.managed_feedback
      where ${kind ? sql`kind = ${kind}` : sql`true`} and ${state ? sql`state = ${state}` : sql`true`} and ${courseId ? sql`course_id = ${courseId}` : sql`true`}
        and ${after ? sql`(at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ at, id }) => ({ value: at.getTime(), id }), (row) => toManaged(row, locale));
  });
}

async function findManaged(transaction: Database, id: string, locale: Locale): Promise<ManagedFeedback> {
  const { rows } = await sql<ManagedRow>`select * from app.managed_feedback where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toManaged(rows[0], locale);
}

export const answerFeedback = (session: Session, id: string, body: z.infer<typeof answerFeedbackRequestSchema>, key: string, locale: Locale): Promise<ManagedFeedback> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "feedback.answer", key, body: { id, ...body } }, async () => {
      await sql`select app.answer_feedback(${id}, ${body.version}, ${body.state}, ${body.answer}, ${requestId()})`.execute(transaction);
      return id;
    });
    return findManaged(transaction, id, locale);
  });

export const tutorRatings = (session: Session): Promise<z.infer<typeof tutorRatingsResponseSchema>> =>
  asSignedIn(session, async (transaction) => {
    type Rating = z.infer<typeof tutorRatingsResponseSchema>["items"][number];
    const { rows } = await sql<Omit<Rating, "average"> & { average: string | null }>`select * from app.tutor_ratings()`.execute(transaction);
    return { items: rows.map(({ courseId, title, ratings, average }) => ({ courseId, title, ratings, average: average === null ? null : Number(average) })) };
  });
