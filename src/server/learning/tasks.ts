import "server-only";
import type { z } from "zod";
import type { createTaskRequestSchema, ManagedTask, managedTasksResponseSchema, saveTaskRequestSchema, TaskContent } from "../../contracts/marking";
import type { courseItemActionSchema, courseItemsQuerySchema } from "../../contracts/materials";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import type { Session } from "../identity/session";
import type { PublishingTransaction } from "../publishing/as-staff";
import { hasStaffHelp } from "../staff-help";
import { actOnItem, createItem, findItem, itemStatus, listItems, saveItem, type ItemRow } from "./items";

/** A tutor's assignments and essays. */
export const toTask = (row: ItemRow<TaskContent>): ManagedTask => ({ ...itemStatus(row), content: row.content });

const findTask = (transaction: PublishingTransaction, id: string) => findItem<ItemRow<TaskContent>>(transaction, "task", id);

export const listTasks = (session: Session, query: z.infer<typeof courseItemsQuerySchema>): Promise<z.infer<typeof managedTasksResponseSchema>> =>
  listItems<ItemRow<TaskContent>, z.infer<typeof managedTasksResponseSchema>["items"][number]>(session, "task", query, (row) => ({
    ...itemStatus(row),
    kind: row.content.kind,
  }));

export const readTask = (session: Session, id: string): Promise<ManagedTask> =>
  asSignedIn(session, async (transaction) => toTask(await findTask(transaction, id)));

export const createTask = (session: Session, { courseId, content }: z.infer<typeof createTaskRequestSchema>, key: string): Promise<ManagedTask> =>
  asSignedIn(session, async (transaction) => toTask(await findTask(transaction, await createItem(transaction, session, { kind: "task", courseId, content, key }))));

export const saveTask = (session: Session, id: string, { version, content }: z.infer<typeof saveTaskRequestSchema>): Promise<ManagedTask> =>
  asSignedIn(session, async (transaction) => {
    await saveItem(transaction, { kind: "task", id, version, content });
    return toTask(await findTask(transaction, id));
  });

export const actOnTask = (session: Session, id: string, request: z.infer<typeof courseItemActionSchema>, key: string): Promise<ManagedTask> =>
  asSignedIn(session, async (transaction) => {
    if (request.action === "finish" && !hasStaffHelp()) {
      const { content, version } = await findTask(transaction, id);
      // Nobody would mark it. Of a version that changed since, the database says so.
      if (version === request.version && content.markedBy === "staff") {
        throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "markedBy", code: "INVALID_FORMAT" }] });
      }
    }
    await actOnItem(transaction, session, { kind: "task", id, request, key });
    return toTask(await findTask(transaction, id));
  });
