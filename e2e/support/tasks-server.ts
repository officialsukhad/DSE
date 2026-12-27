import type { BrowserContext } from "@playwright/test";
import { localeQuerySchema } from "../../src/contracts/catalogue";
import type { MaterialReview } from "../../src/contracts/material-review";
import {
  createTaskRequestSchema,
  managedTaskSchema,
  managedTasksResponseSchema,
  maximumWorkVersions,
  savedWorkSchema,
  saveTaskRequestSchema,
  saveWorkRequestSchema,
  selfCheckRequestSchema,
  studentTaskSchema,
  submitWorkRequestSchema,
  tasksQuerySchema,
  tasksResponseSchema,
  writtenWorkSchema,
  writtenWorksQuerySchema,
  writtenWorksResponseSchema,
  type ManagedTask,
  type StudentTask,
  type TaskContent,
} from "../../src/contracts/marking";
import { courseItemActionSchema, courseItemsQuerySchema, type AvailableMaterials } from "../../src/contracts/materials";
import * as examples from "../../tests/support/learning-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { RevisionServer } from "./revision-server";
import { ok, read } from "./site-server";

const unwritten: Pick<StudentTask, "state" | "draft" | "versions" | "guide" | "exampleAnswer" | "canSubmit"> = {
  state: "notStarted",
  draft: { revision: 0, plan: "", paragraphs: [], files: [], savedAt: null },
  versions: [],
  guide: null,
  exampleAnswer: null,
  canSubmit: false,
};
/** What a version is made of. */
const contentOf = ({ paragraphs, files }: Pick<StudentTask["draft"], "paragraphs" | "files">) => JSON.stringify([paragraphs.map(({ text }) => text), files.map(({ id }) => id)]);
export const lateTaskId = "00000000-0000-4000-8000-000000000881";

/** The tasks of a tutor, and what a student writes for them. */
export class TasksServer extends RevisionServer {
  readonly tasks: { item: ManagedTask; finished: TaskContent[] }[] = [];
  studentTasks: StudentTask[] = [
    { ...structuredClone(examples.exampleStudentTask), ...structuredClone(unwritten) },
    { ...structuredClone(examples.exampleStudentTask), ...structuredClone(unwritten), id: lateTaskId, title: "Example assignment", kind: "assignment", minutes: null, length: null, dueAt: "2026-01-05T02:00:00.000Z", late: "acceptAndMarkLate" },
  ];
  /** What a student sees after handing in. */
  exampleAnswer: StudentTask["exampleAnswer"] = [{ kind: "text", text: "A made-up example answer." }];

  constructor(identity: IdentityServer) {
    super(identity);
    this.addManagedTasks();
    this.addStudentTasks();
    this.addWrittenWork();
  }

  /** The example, finished once, in a course of the test. */
  addTask(courseId: string) {
    this.tasks.push({ item: { ...structuredClone(examples.exampleTask), courseId }, finished: [examples.exampleTask.content] });
  }

  private addManagedTasks() {
    const find = (context: BrowserContext, id: string) => {
      const found = this.tasks.find(({ item }) => item.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      this.ownCourse(context, found.item.courseId, "course.edit");
      return found;
    };
    this.on("GET /managed-tasks", ({ context, query }) => {
      const { courseId, archived } = read(courseItemsQuerySchema, query);
      this.ownCourse(context, courseId, "course.edit");
      const items = this.tasks
        .filter(({ item }) => item.courseId === courseId && item.archived === archived)
        .map(({ item: { content, ...item } }) => ({ ...item, kind: content.kind }));
      return ok(managedTasksResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /managed-tasks", ({ context, request }) => {
      const { courseId, content } = read(createTaskRequestSchema, this.body(request));
      this.ownCourse(context, courseId, "course.edit");
      const item: ManagedTask = { ...examples.exampleTask, id: this.newId(), courseId, version: 1, title: content.title, content, updatedAt: this.now(), latest: null, hasChanges: false };
      this.tasks.unshift({ item, finished: [] });
      return ok(managedTaskSchema, item, 201);
    });
    this.on("GET /managed-tasks/*", ({ context, parts: [id] }) => ok(managedTaskSchema, find(context, id!).item));
    this.on("PUT /managed-tasks/*", ({ context, request, parts: [id] }) => {
      const { item } = find(context, id!);
      const { version, content } = read(saveTaskRequestSchema, this.body(request));
      if (version !== item.version || item.archived) throw new Refusal("CONFLICT");
      this.change(item, { content, title: content.title, hasChanges: item.latest !== null });
      return ok(managedTaskSchema, item);
    });
    this.on("POST /managed-tasks/*/actions", ({ context, request, parts: [id] }) => {
      const { item, finished } = find(context, id!);
      const { action, version } = read(courseItemActionSchema, this.body(request));
      if (version !== item.version) throw new Refusal("CONFLICT");
      if (action === "finish") {
        if (item.content.markedBy === "staff") throw new Refusal("VALIDATION_FAILED", [{ path: "content.markedBy", code: "INVALID_FORMAT" }]);
        finished.push(item.content);
        this.change(item, { latest: finished.length, hasChanges: false });
      } else this.change(item, { archived: action === "archive" });
      return ok(managedTaskSchema, item);
    });
  }

  protected override otherMaterials(courseId: string): AvailableMaterials["items"] {
    return [
      ...super.otherMaterials(courseId),
      ...this.tasks
        .filter(({ item }) => item.courseId === courseId && !item.archived)
        .map(({ item: { id, title, latest } }) => ({ kind: "task" as const, id, title, latest, isReady: latest !== null })),
    ];
  }
  protected override otherReview(id: string, number: number): MaterialReview | null {
    const found = this.tasks.find(({ item }) => item.id === id);
    const content = found?.finished[number - 1];
    if (!found || !content) return super.otherReview(id, number);
    return { kind: "task", number, task: { ...found.item, content } };
  }

  private taskOf(context: BrowserContext, id: string): StudentTask {
    this.learner(context);
    const found = this.studentTasks.find((task) => task.id === id);
    if (!found) throw new Refusal("NOT_FOUND");
    return found;
  }
  private isPastDue = ({ dueAt }: StudentTask) => dueAt !== null && Date.parse(dueAt) < Date.now();
  /** As the server shows it now. */
  private shownTask(task: StudentTask): StudentTask {
    const [newest] = task.versions;
    const { draft } = task;
    const isEmpty = draft.paragraphs.length + draft.files.length === 0;
    const isSame = newest !== undefined && contentOf(newest) === contentOf(draft);
    return {
      ...task,
      state: newest ? "submitted" : draft.revision > 0 ? "draft" : "notStarted",
      guide: newest ? examples.exampleStudentTask.guide : null,
      exampleAnswer: newest ? this.exampleAnswer : null,
      canSubmit: !isEmpty && !isSame && !(task.late === "refuse" && this.isPastDue(task)) && task.versions.length < maximumWorkVersions,
    };
  }
  /** Also what another device does. */
  writeDraft(task: StudentTask, draft: Partial<StudentTask["draft"]>) {
    task.draft = { ...task.draft, ...draft, revision: task.draft.revision + 1, savedAt: this.now() };
  }

  private addStudentTasks() {
    this.on("GET /tasks", ({ context, query }) => {
      this.learner(context, false);
      const { kind } = read(tasksQuerySchema, query);
      const items = this.studentTasks
        .filter((task) => this.hasAccess && (!kind || task.kind === kind))
        .map((task) => this.shownTask(task))
        .map(({ id, courseId, courseTitle, title, kind: itsKind, dueAt, state }) => ({ id, courseId, courseTitle, title, kind: itsKind, dueAt, state }));
      return ok(tasksResponseSchema, { items, nextCursor: null });
    });
    this.on("GET /tasks/*", ({ context, query, parts: [id] }) => {
      read(localeQuerySchema, query);
      return ok(studentTaskSchema, this.shownTask(this.taskOf(context, id!)));
    });
    this.on("PUT /tasks/*/draft", ({ context, request, parts: [id] }) => {
      const task = this.taskOf(context, id!);
      const { revision, plan, paragraphs, fileIds } = read(saveWorkRequestSchema, this.body(request));
      if (revision !== task.draft.revision) throw new Refusal("CONFLICT");
      const files = fileIds.map((fileId) => {
        const file = this.files.get(fileId)?.record;
        if (file?.purpose !== "studentWork" || !task.canAttach) throw new Refusal("VALIDATION_FAILED", [{ path: "fileIds", code: "INVALID_FORMAT" }]);
        return file;
      });
      this.writeDraft(task, { plan, paragraphs, files });
      return ok(savedWorkSchema, { revision: task.draft.revision, savedAt: task.draft.savedAt!, canSubmit: this.shownTask(task).canSubmit });
    });
    this.on("POST /tasks/*/submit", ({ context, request, parts: [id] }) => {
      const task = this.taskOf(context, id!);
      const { revision } = read(submitWorkRequestSchema, this.body(request));
      const { draft, versions } = task;
      if (revision !== draft.revision) throw new Refusal("CONFLICT");
      if (versions[0] && contentOf(versions[0]) === contentOf(draft)) return ok(studentTaskSchema, this.shownTask(task));
      if (draft.paragraphs.length + draft.files.length === 0) throw new Refusal("VALIDATION_FAILED", [{ path: "revision", code: "REQUIRED" }]);
      if (!this.shownTask(task).canSubmit) throw new Refusal("ACTION_FORBIDDEN");
      versions.unshift({
        number: versions.length + 1,
        taskNumber: task.number,
        submittedAt: this.now(),
        isLate: task.late === "acceptAndMarkLate" && this.isPastDue(task),
        paragraphs: draft.paragraphs,
        files: draft.files,
        selfCheck: null,
        reportId: null,
      });
      return ok(studentTaskSchema, this.shownTask(task));
    });
    this.on("PUT /tasks/*/versions/*/self-check", ({ context, request, parts: [id, number] }) => {
      const task = this.taskOf(context, id!);
      const version = task.versions.find((one) => String(one.number) === number);
      if (!version) throw new Refusal("NOT_FOUND");
      const check = read(selfCheckRequestSchema, this.body(request));
      const isWrong = check.marks.some(({ criterionId, marks }) => marks > (task.criteria.find((criterion) => criterion.id === criterionId)?.maximum ?? -1));
      if (isWrong) throw new Refusal("VALIDATION_FAILED", [{ path: "marks", code: "INVALID_FORMAT" }]);
      version.selfCheck = check;
      return ok(studentTaskSchema, this.shownTask(task));
    });
  }

  /** Only what someone wrote, and only once the task is closed to them. */
  private addWrittenWork() {
    const works = () =>
      this.studentTasks
        .filter(({ draft }) => !this.hasAccess && draft.revision > 0)
        .map(({ id, kind, title, draft, versions }) => ({
          ...{ taskId: id, kind, title, savedAt: draft.savedAt, submittedAt: versions[0]?.submittedAt ?? null },
          draft: { plan: draft.plan, paragraphs: draft.paragraphs },
          versions: versions.map(({ number, submittedAt, isLate, paragraphs }) => ({ number, submittedAt, isLate, paragraphs })),
        }));
    this.on("GET /written-work", ({ context, query }) => {
      this.learner(context, false);
      read(writtenWorksQuerySchema, query);
      const items = works().map(({ taskId, kind, title, savedAt, submittedAt }) => ({ taskId, kind, title, savedAt, submittedAt }));
      return ok(writtenWorksResponseSchema, { items, nextCursor: null });
    });
    this.on("GET /written-work/*", ({ context, query, parts: [id] }) => {
      this.learner(context, false);
      read(localeQuerySchema, query);
      const found = works().find(({ taskId }) => taskId === id);
      if (!found) throw new Refusal("NOT_FOUND");
      return ok(writtenWorkSchema, found);
    });
  }
}
