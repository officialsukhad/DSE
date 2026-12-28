import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type { copyCourseRequestSchema, featuredCoursesSchema, libraryQuerySchema, libraryResponseSchema, ManagedTutor, managedTutorsResponseSchema, moveCourseRequestSchema, VideoUsage } from "../../contracts/operations";
import type { CourseDraft, ManagedCourse } from "../../contracts/publishing";
import { asSignedIn } from "../database/signed-in";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { createDraft, findManaged } from "../publishing/courses";
import { once } from "../publishing/once";

/** Who looks after which course, and everything that tutors made, as staff see it. */

export function listTutors(session: Session, { cursor, limit }: z.infer<typeof pageQuerySchema>): Promise<z.infer<typeof managedTutorsResponseSchema>> {
  const cursors = pageCursors("managedTutors");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Omit<ManagedTutor, "waitingWork"> & { createdAt: Date }>`
      select * from app.managed_tutors where ${after ? sql`(created_at, id) > (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at, id limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), ({ id, name, courses, students, profileId }) => ({
      // Staff do not mark work, so none waits for a tutor (`STAFF_HELP`).
      id, name, courses, students, waitingWork: 0, profileId,
    }));
  });
}

export const moveCourse = (session: Session, id: string, body: z.infer<typeof moveCourseRequestSchema>, key: string): Promise<ManagedCourse> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "courses.move", key, body: [id, body] }, async () => {
      await sql`select app.move_course(${id}, ${body.version}, ${body.tutorId}, ${body.reason}, ${hasProof(session)}, ${requestId()})`.execute(transaction);
      return id;
    });
    return findManaged(transaction, id);
  });

/** Every module and lesson gets a new identifier, because the old ones belong to the old course for ever. */
export const copyCourse = (session: Session, from: string, { title }: z.infer<typeof copyCourseRequestSchema>, key: string): Promise<ManagedCourse> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "courses.copy", key, body: [from, title] }, async () => {
      const { content } = await findManaged(transaction, from);
      const empty: CourseDraft = { ...content, title, slug: null, price: null, modules: [] };
      const to = await createDraft(transaction, empty);
      const named = content.modules.flatMap(({ lessons }) => lessons.flatMap(({ materials }) => materials ?? [])).filter(({ kind }) => kind !== "video");
      const { rows } = await sql<{ copies: string }>`select app.copy_materials(${from}, ${to}, ${JSON.stringify(named)}::jsonb)::text as copies`.execute(transaction);
      const copies = z.record(z.string(), z.string()).parse(JSON.parse(rows[0]!.copies));
      const modules = content.modules.map((part) => ({
        ...part,
        id: randomUUID(),
        lessons: part.lessons.map(({ materials, ...lesson }) => ({
          ...lesson,
          id: randomUUID(),
          ...(materials && { materials: materials.flatMap((material) => (material.kind !== "video" && copies[material.id] ? [{ ...material, id: copies[material.id]!, number: 1 }] : [])) }),
        })),
      }));
      await sql`select app.save_course_draft(${to}, 1, ${JSON.stringify({ ...empty, modules })}::jsonb)`.execute(transaction);
      return to;
    });
    return findManaged(transaction, id);
  });

type Featured = z.infer<typeof featuredCoursesSchema>;

export const readFeatured = (session: Session): Promise<Featured> =>
  asSignedIn(session, async (transaction) => (await sql<Featured>`select version, course_ids from app.managed_featured`.execute(transaction)).rows[0]!);

export const saveFeatured = (session: Session, { version, courseIds }: Featured): Promise<Featured> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_featured(${version}, ${courseIds}::uuid[], ${requestId()})`.execute(transaction);
    return (await sql<Featured>`select version, course_ids from app.managed_featured`.execute(transaction)).rows[0]!;
  });

export function listLibrary(session: Session, { locale, kind, courseId, q, unused, state, cursor, limit }: z.infer<typeof libraryQuerySchema>): Promise<z.infer<typeof libraryResponseSchema>> {
  const cursors = pageCursors("library", locale, kind, courseId, q, unused, state);
  const after = cursors.read(cursor);
  type Item = z.infer<typeof libraryResponseSchema>["items"][number];
  type Row = Pick<Item, "id" | "kind" | "title" | "ownerName" | "state"> & { readonly courseId: string | null; readonly courseTitle: string; readonly isPublic: boolean; readonly updatedAt: Date };
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select id, kind, coalesce(titles ->> ${locale}::text, titles ->> 'en', titles ->> 'zh-HK', titles ->> 'topic') as title, course_id, course_title ->> ${locale}::text as course_title, owner_name, state, is_public, updated_at
      from app.content_library
      where ${kind ? sql`kind = ${kind}` : sql`true`} and ${courseId ? sql`course_id = ${courseId}` : sql`true`}
        and ${q ? sql`position(app.folded(${q}) in words) > 0` : sql`true`} and ${unused ? sql`not is_used` : sql`true`} and ${state ? sql`state = ${state}` : sql`true`}
        and ${after ? sql`(updated_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by updated_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ updatedAt, id }) => ({ value: updatedAt.getTime(), id }), (row) => ({
      id: row.id, kind: row.kind, title: row.title, course: row.courseId && { id: row.courseId, title: row.courseTitle }, ownerName: row.ownerName,
      state: row.state, isInPublishedCourse: row.isPublic, updatedAt: row.updatedAt.toISOString(),
    } as Item));
  });
}

export const videoUsageQuerySchema = z.object({ month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/) });

/**
 * The company gives storage, traffic and cost only to the key of the whole account, which this server never has.
 * They stay unknown until someone decides how to get them.
 */
export const readVideoUsage = (session: Session, { month }: z.infer<typeof videoUsageQuerySchema>): Promise<VideoUsage> =>
  asSignedIn(session, async (transaction) => {
    const first = `${month}-01`;
    const { rows } = await sql<{ figures: string }>`select app.video_figures(${first}::date, (${first}::date + interval '1 month')::date)::text as figures`.execute(transaction);
    return { month, asOf: null, storedBytes: null, sentBytes: null, costUsCents: null, ...(JSON.parse(rows[0]!.figures) as Omit<VideoUsage, "month" | "asOf" | "storedBytes" | "sentBytes" | "costUsCents">) };
  });
