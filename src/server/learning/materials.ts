import "server-only";
import { sql } from "kysely";
import type { TestContent } from "../../contracts/assessment";
import type { TaskContent } from "../../contracts/marking";
import type { MaterialReview } from "../../contracts/material-review";
import type { AvailableMaterials, FileRecord, ManagedVideo } from "../../contracts/materials";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import type { Session } from "../identity/session";
import type { PublishingTransaction } from "../publishing/as-staff";
import { toDocument, type DocumentContent, type FinishedVersion } from "./documents";
import { requireOwnCourse, type ItemRow } from "./items";
import { toTask } from "./tasks";
import { toTest } from "./tests";

/** Far more than a course has. It only keeps one reply from growing without end. */
const most = 2000;

/** Everything of this course that can be put in a lesson, last changed first. */
export function listMaterials(session: Session, courseId: string): Promise<AvailableMaterials> {
  return asSignedIn(session, async (transaction) => {
    await requireOwnCourse(transaction, courseId);
    const { rows } = await sql<AvailableMaterials["items"][number]>`
      select kind, id, title, latest, is_ready from (
        select 'video' as kind, id, title, null::integer as latest, state = 'ready' as is_ready, updated_at
          from app.managed_videos where course_id = ${courseId} and not archived
        union all
        select kind, id, content -> 'title', latest, latest is not null, updated_at
          from app.managed_items where course_id = ${courseId} and not archived
      ) materials
      order by updated_at desc, id limit ${most}
    `.execute(transaction);
    return { items: rows };
  });
}

type ReviewedVideo = Omit<ManagedVideo, "durationSeconds"> & { readonly kind: "video"; readonly seconds: number | null };
/** One finished version, in place of the draft. */
export type ReviewedItem<Kind extends string, Content> = ItemRow<Content> & {
  readonly kind: Kind;
  readonly number: number;
  readonly versions: FinishedVersion<Content>[];
};
type Reviewed = ReviewedVideo | ReviewedItem<"document", DocumentContent> | ReviewedItem<"test", TestContent> | ReviewedItem<"task", TaskContent>;

/** One material as a lesson names it, with its answers, for its tutor and for whoever approves the course. */
export function reviewMaterial(session: Session, courseId: string, id: string, number: number | undefined): Promise<MaterialReview> {
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ material: Reviewed | null }>`
      select app.review_material(${courseId}, ${id}, ${number ?? null}) as material
    `.execute(transaction);
    const material = rows[0]!.material;
    if (!material) throw new ApiError("NOT_FOUND");
    if (material.kind === "video") {
      const { kind, seconds, ...video } = material;
      return { kind, video: { ...video, courseId, durationSeconds: seconds, updatedAt: new Date(video.updatedAt).toISOString() } };
    }
    return reviewItem(transaction, { ...material, courseId });
  });
}

async function reviewItem(transaction: PublishingTransaction, item: Exclude<Reviewed, ReviewedVideo>): Promise<MaterialReview> {
  if (item.kind === "test") return reviewTest(transaction, item);
  if (item.kind === "task") return { kind: "task", number: item.number, task: toTask(item) };
  const { rows } = await sql<{ file: FileRecord | null }>`select app.find_file(${item.content.fileId}) -> 'file' as file`.execute(transaction);
  return { kind: "document", number: item.number, document: toDocument({ ...item, file: rows[0]!.file }), fileId: item.content.fileId! };
}

type ReviewedTest = Extract<MaterialReview, { kind: "test" }>;

async function reviewTest(transaction: PublishingTransaction, item: ReviewedItem<"test", TestContent>): Promise<ReviewedTest> {
  const { rows: questions } = await sql<ReviewedTest["questions"][number]>`
    select id, number, content from app.review_questions(${item.id}, ${item.number}) order by place
  `.execute(transaction);
  const marks = questions.reduce((sum, { content }) => sum + content.parts.reduce((total, part) => total + part.marks, 0), 0);
  return { kind: "test", number: item.number, test: toTest({ ...item, marks }), questions };
}
