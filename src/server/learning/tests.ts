import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { createTestRequestSchema, ManagedTest, managedTestsResponseSchema, saveTestRequestSchema, TestContent } from "../../contracts/assessment";
import type { courseItemActionSchema, courseItemsQuerySchema } from "../../contracts/materials";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import type { Session } from "../identity/session";
import type { PublishingTransaction } from "../publishing/as-staff";
import { hasStaffHelp } from "../staff-help";
import { actOnItem, createItem, findItem, itemStatus, listItems, saveItem, type ItemRow } from "./items";

/** A tutor's tests. Each names numbered questions, and finishing freezes that list. */
export type TestRow = ItemRow<TestContent> & { readonly marks: number };
const marks = sql`app.marks_of_test(content) as marks`;

export const toTest = (row: TestRow): ManagedTest => ({ ...itemStatus(row), content: row.content, marks: row.marks });

const findTest = (transaction: PublishingTransaction, id: string) => findItem<TestRow>(transaction, "test", id, marks);

export const listTests = (session: Session, query: z.infer<typeof courseItemsQuerySchema>): Promise<z.infer<typeof managedTestsResponseSchema>> =>
  listItems<TestRow, z.infer<typeof managedTestsResponseSchema>["items"][number]>(
    session,
    "test",
    query,
    (row) => ({ ...itemStatus(row), marks: row.marks, kind: row.content.kind, questions: row.content.questions.length }),
    marks,
  );

export const readTest = (session: Session, id: string): Promise<ManagedTest> =>
  asSignedIn(session, async (transaction) => toTest(await findTest(transaction, id)));

export const createTest = (session: Session, { courseId, content }: z.infer<typeof createTestRequestSchema>, key: string): Promise<ManagedTest> =>
  asSignedIn(session, async (transaction) => toTest(await findTest(transaction, await createItem(transaction, session, { kind: "test", courseId, content, key }))));

export const saveTest = (session: Session, id: string, { version, content }: z.infer<typeof saveTestRequestSchema>): Promise<ManagedTest> =>
  asSignedIn(session, async (transaction) => {
    await saveItem(transaction, { kind: "test", id, version, content });
    return toTest(await findTest(transaction, id));
  });

export const actOnTest = (session: Session, id: string, request: z.infer<typeof courseItemActionSchema>, key: string): Promise<ManagedTest> =>
  asSignedIn(session, async (transaction) => {
    if (request.action === "finish" && !hasStaffHelp()) {
      const { content, version } = await findTest(transaction, id);
      // Nobody would mark it. Of a version that changed since, the database says so.
      if (version === request.version && content.writtenMarkedBy === "staff") {
        throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "writtenMarkedBy", code: "INVALID_FORMAT" }] });
      }
    }
    await actOnItem(transaction, session, { kind: "test", id, request, key });
    return toTest(await findTest(transaction, id));
  });
