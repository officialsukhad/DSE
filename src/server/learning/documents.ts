import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type {
  courseItemActionSchema,
  courseItemsQuerySchema,
  createDocumentRequestSchema,
  FileRecord,
  ManagedDocument,
  managedDocumentsResponseSchema,
  saveDocumentRequestSchema,
} from "../../contracts/materials";
import { asSignedIn } from "../database/signed-in";
import type { Session } from "../identity/session";
import type { PublishingTransaction } from "../publishing/as-staff";
import { actOnItem, createItem, findItem, itemStatus, listItems, saveItem, type ItemRow } from "./items";

/** A tutor's documents. The draft and each finished version have this content. */
export type DocumentContent = Omit<z.infer<typeof createDocumentRequestSchema>, "courseId">;

export interface FinishedVersion<Content> {
  readonly number: number;
  readonly content: Content;
  readonly finishedAt: string;
  readonly change: string;
}

export type DocumentRow = ItemRow<DocumentContent> & {
  readonly file: FileRecord | null;
  readonly versions: FinishedVersion<DocumentContent>[] | null;
};

const extra = sql`
  app.find_file((content ->> 'fileId')::uuid) -> 'file' as file,
  (
    select jsonb_agg(jsonb_build_object('number', number, 'content', versions.content, 'finishedAt', finished_at, 'change', change) order by number desc)
    from app.managed_item_versions versions where item_id = items.id
  ) as versions
`;

export const toDocument = (row: DocumentRow): ManagedDocument => ({
  ...itemStatus(row),
  language: row.content.language,
  file: row.file,
  pages: row.content.pages,
  versions: (row.versions ?? []).map(({ number, content, finishedAt, change }) => ({
    number,
    // Nothing is finished without a file and its pages.
    fileId: content.fileId!,
    pages: content.pages!,
    finishedAt: new Date(finishedAt).toISOString(),
    change,
  })),
});

const findDocument = async (transaction: PublishingTransaction, id: string) => toDocument(await findItem<DocumentRow>(transaction, "document", id, extra));

export const listDocuments = (
  session: Session,
  query: z.infer<typeof courseItemsQuerySchema>,
): Promise<z.infer<typeof managedDocumentsResponseSchema>> => listItems<DocumentRow, ManagedDocument>(session, "document", query, toDocument, extra);

export const readDocument = (session: Session, id: string): Promise<ManagedDocument> =>
  asSignedIn(session, (transaction) => findDocument(transaction, id));

export const createDocument = (
  session: Session,
  { courseId, ...content }: z.infer<typeof createDocumentRequestSchema>,
  key: string,
): Promise<ManagedDocument> =>
  asSignedIn(session, async (transaction) => findDocument(transaction, await createItem(transaction, session, { kind: "document", courseId, content, key })));

export const saveDocument = (
  session: Session,
  id: string,
  { version, change, ...content }: z.infer<typeof saveDocumentRequestSchema>,
): Promise<ManagedDocument> =>
  asSignedIn(session, async (transaction) => {
    await saveItem(transaction, { kind: "document", id, version, content, change });
    return findDocument(transaction, id);
  });

export const actOnDocument = (session: Session, id: string, request: z.infer<typeof courseItemActionSchema>, key: string): Promise<ManagedDocument> =>
  asSignedIn(session, async (transaction) => {
    await actOnItem(transaction, session, { kind: "document", id, request, key });
    return findDocument(transaction, id);
  });
