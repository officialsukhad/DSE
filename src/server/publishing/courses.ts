import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { FieldError } from "../../contracts/api";
import type { CourseDetail } from "../../contracts/catalogue";
import {
  courseReadySchema,
  type CourseAction,
  type CourseActionRequest,
  type CourseDraft,
  type createCourseRequestSchema,
  type ManagedCourse,
  type managedCoursesQuerySchema,
  type managedCoursesResponseSchema,
  type saveCourseRequestSchema,
  type workingStates,
} from "../../contracts/publishing";
import type { Locale } from "../../i18n/locales";
import { buildCourseDetail } from "../catalogue/course-detail";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { wakeJobs } from "../jobs/run";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { asStaff, missingFrom, nameOf, refuseMissing, statusOf, type PublishingTransaction, type SavedName, type StatusRow } from "./as-staff";
import { once } from "./once";

/**
 * Courses as their tutor and the Super admins see them. The views and functions in the database decide who sees and
 * does what, and record it. The rules are in docs/contracts/s03-publishing.md.
 */

type WorkingState = (typeof workingStates)[number];

interface ManagedRow extends StatusRow<WorkingState> {
  readonly ownerName: SavedName;
  readonly content: CourseDraft;
  readonly liveContent: CourseDraft | null;
  readonly slugFixed: boolean;
  readonly canEdit: boolean;
  readonly actions: CourseAction[];
  readonly missingCourses: string[];
}

interface EventRow {
  readonly recordedAt: Date;
  readonly action: CourseAction;
  readonly number: number;
  readonly byName: SavedName;
  readonly note: string | null;
}

const statusColumns = sql`
  id, version, archived, updated_at, working_number, working_state, publish_at, live_number, live_state, live_since
`;

export async function findManaged(transaction: PublishingTransaction, id: string): Promise<ManagedCourse> {
  const { rows } = await sql<ManagedRow>`
    select ${statusColumns}, owner_name, content, slug_fixed, can_edit, actions,
      case when working_number is not null then live_content end as live_content,
      -- What visitors would see, or else what is being written.
      app.missing_courses(array(select jsonb_array_elements_text(
        case when live_state = 'published' then live_content else content end -> 'bundledCourses'
      ))::uuid[]) as missing_courses
    from app.managed_courses where id = ${id}
  `.execute(transaction);
  const [row] = rows;
  if (!row) throw new ApiError("NOT_FOUND");
  const events = await sql<EventRow>`
    select recorded_at, action, number, by_name, note
    from app.managed_course_events where course_id = ${id} order by id desc limit 50
  `.execute(transaction);
  return {
    ...statusOf(row),
    ownerName: nameOf(row.ownerName),
    content: row.content,
    liveContent: row.liveContent,
    slugFixed: row.slugFixed,
    missingCourses: row.missingCourses,
    canEdit: row.canEdit,
    actions: row.actions,
    history: events.rows.map(({ recordedAt, action, number, byName, note }) => ({
      at: recordedAt.toISOString(),
      action,
      number,
      byName: nameOf(byName),
      note,
    })),
  };
}

export const readManagedCourse = (session: Session, id: string) =>
  asStaff(session, (transaction) => findManaged(transaction, id));

/** Last changed first. `own` shows only the person's own courses, even to someone who may see all. */
export function listManagedCourses(
  session: Session,
  { view, working, live, archived, cursor, limit }: z.infer<typeof managedCoursesQuerySchema>,
): Promise<z.infer<typeof managedCoursesResponseSchema>> {
  const cursors = pageCursors("managedCourses", view, working, live, archived);
  const after = cursors.read(cursor);
  interface Row extends StatusRow<WorkingState> {
    readonly ownerName: SavedName;
    readonly title: CourseDraft["title"];
    readonly type: CourseDraft["type"];
    readonly subject: string;
  }
  return asStaff(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select ${statusColumns}, owner_name, content -> 'title' as title, content ->> 'type' as type, content ->> 'subject' as subject
      from app.managed_courses
      where archived = ${archived}
        and (is_owner or ${view === "all"})
        and (${working ?? null}::text is null or working_state = ${working ?? null})
        and (${live ?? null}::text is null or live_state = ${live ?? null})
        and (${after?.id ?? null}::uuid is null or (updated_at, id) < (${after && new Date(after.value)}, ${after?.id ?? null}))
      order by updated_at desc, id desc
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(
      rows,
      limit,
      ({ updatedAt, id }) => ({ value: updatedAt.getTime(), id }),
      (row) => ({ ...statusOf(row), title: row.title, type: row.type, subject: row.subject, ownerName: nameOf(row.ownerName) }),
    );
  });
}

/** Everything that a new course does not have yet. The tutor chooses the languages, so these are only a start. */
const emptyCourse = {
  slug: null,
  summary: { en: "", "zh-HK": "" },
  description: { en: [], "zh-HK": [] },
  forms: [],
  examYear: null,
  teachingLanguage: "chinese",
  examLanguage: "chinese",
  tutors: [],
  price: null,
  // 12 months, from the client. Staff can change it for each course.
  accessDays: 365,
  artwork: "general",
  includes: [],
  objectives: [],
  modules: [],
  faqs: [],
  bundledCourses: [],
} satisfies Omit<CourseDraft, "title" | "type" | "subject">;

export async function createDraft(transaction: PublishingTransaction, content: CourseDraft): Promise<string> {
  const { rows } = await sql<{ id: string }>`select app.create_course(${JSON.stringify(content)}::jsonb) as id`.execute(transaction);
  return rows[0]!.id;
}

export function createCourse(
  session: Session,
  { title, type, subject }: z.infer<typeof createCourseRequestSchema>,
  key: string,
): Promise<ManagedCourse> {
  const { personId } = session;
  const content: CourseDraft = { ...emptyCourse, title, type, subject };
  return asStaff(session, async (transaction) => {
    const id = await once(transaction, { personId, kind: "courses.create", key, body: content }, () => createDraft(transaction, content));
    return findManaged(transaction, id);
  });
}

export function saveCourseDraft(
  session: Session,
  id: string,
  { version, content }: z.infer<typeof saveCourseRequestSchema>,
): Promise<ManagedCourse> {
  return asStaff(session, async (transaction) => {
    await sql`select app.save_course_draft(${id}, ${version}, ${JSON.stringify(content)}::jsonb)`.execute(transaction);
    return findManaged(transaction, id);
  });
}

const needsReady: readonly CourseAction[] = ["submit", "approve", "publish"];

export async function actOnCourse(session: Session, id: string, request: CourseActionRequest, key: string): Promise<ManagedCourse> {
  const { action, version } = request;
  const publishAt = "publishAt" in request ? request.publishAt : null;
  const note = "note" in request ? request.note : null;
  const course = await asStaff(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "courses.act", key, body: [id, request] }, async () => {
      if (needsReady.includes(action)) await requireReadyCourse(transaction, id, action, version);
      await sql`
        select app.act_on_course(${id}, ${action}, ${version}, ${publishAt}, ${note}, ${hasProof(session)}, ${requestId()})
      `.execute(transaction);
      return id;
    });
    return findManaged(transaction, id);
  });
  // People may wait for a course that was hidden for a while.
  if (action === "publish") afterReply("jobs.failed", wakeJobs);
  return course;
}

/**
 * Names everything that keeps a course from being shown. If the action is not possible anyway, this says nothing and
 * the function in the database refuses it. If the content changes in between, so does the version, and that is refused too.
 */
async function requireReadyCourse(transaction: PublishingTransaction, id: string, action: CourseAction, version: number) {
  const { rows } = await sql<{ content: CourseDraft; problems: FieldError[] }>`
    select content, app.course_problems(id, content) as problems
    from app.managed_courses where id = ${id} and version = ${version} and ${action} = any (actions)
  `.execute(transaction);
  if (rows[0]) refuseMissing(missingFrom(courseReadySchema, rows[0].content), rows[0].problems);
}

/** The course page as a visitor would see this version. It has no batches until the course is public. */
export function previewCourse(session: Session, id: string, locale: Locale): Promise<CourseDetail> {
  return asStaff(session, async (transaction) => {
    const { content } = await findManaged(transaction, id);
    refuseMissing(missingFrom(courseReadySchema, content));
    return buildCourseDetail(transaction, { id, content }, locale);
  });
}
