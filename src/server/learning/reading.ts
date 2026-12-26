import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { documentPlaceRequestSchema, documentsQuerySchema, documentsResponseSchema, StudentDocument, StudentDocumentSummary } from "../../contracts/learning";
import type { Locale } from "../../i18n/locales";
import { asSignedIn } from "../database/signed-in";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";
import type { DocumentContent } from "./documents";
import { findLessons, nameLesson } from "./lessons";

/** The documents of a student's open courses. */
type Words = Readonly<Record<Locale, string>>;

interface Row {
  readonly id: string;
  readonly courseId: string;
  readonly courseTitle: Words;
  readonly title: Words;
  readonly number: number;
  readonly pages: number;
  readonly language: StudentDocumentSummary["language"];
  readonly change: string | null;
  readonly finishedAt: Date;
  /** The newest version that this student opened. */
  readonly opened: number | null;
}

/** The newest version first. */
export function listStudentDocuments(
  session: Session,
  { locale, courseId, cursor, limit }: z.infer<typeof documentsQuerySchema>,
): Promise<z.infer<typeof documentsResponseSchema>> {
  const cursors = pageCursors("studentDocuments", courseId);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select * from app.my_documents
      where ${courseId ? sql`course_id = ${courseId}` : sql`true`}
        and ${after ? sql`(finished_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by finished_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ finishedAt, id }) => ({ value: finishedAt.getTime(), id }), (row) => ({
      id: row.id,
      courseId: row.courseId,
      courseTitle: row.courseTitle[locale],
      title: row.title[locale],
      number: row.number,
      pages: row.pages,
      language: row.language,
      update: row.opened !== null && row.opened < row.number ? { change: row.change } : null,
    }));
  });
}

type Opened = Pick<StudentDocument, "courseId" | "number" | "latest" | "canDownload" | "lastPage" | "update"> & {
  readonly courseTitle: Words;
  readonly content: DocumentContent;
  readonly lessonIds: string[];
};

/** Opens a document, which is remembered. */
export function readStudentDocument(session: Session, id: string, number: number | undefined, locale: Locale): Promise<StudentDocument> {
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ opened: Opened }>`select app.open_document(${id}, ${number ?? null}) as opened`.execute(transaction);
    const { courseTitle, content, lessonIds, ...document } = rows[0]!.opened;
    const lessons = await findLessons(transaction, document.courseId);
    return {
      ...document,
      id,
      courseTitle: courseTitle[locale],
      title: content.title[locale],
      // Nothing is finished without a file and its pages.
      pages: content.pages!,
      fileId: content.fileId!,
      language: content.language,
      lessons: lessons.filter(({ lessonId }) => lessonIds.includes(lessonId)).map((lesson) => nameLesson(lesson, locale)),
    };
  });
}

export async function keepPlace(session: Session, id: string, { number, page }: z.infer<typeof documentPlaceRequestSchema>): Promise<void> {
  await asSignedIn(session, (transaction) => sql`select app.keep_place(${id}, ${number}, ${page})`.execute(transaction));
}
