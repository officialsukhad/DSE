import type { BrowserContext } from "@playwright/test";
import type { MaterialReview } from "../../src/contracts/material-review";
import {
  bankQuestionSchema,
  bankQuestionsQuerySchema,
  bankQuestionsResponseSchema,
  commitImportRequestSchema,
  createQuestionRequestSchema,
  createTestRequestSchema,
  managedTestSchema,
  managedTestsResponseSchema,
  questionActionRequestSchema,
  questionImportSchema,
  questionImportsResponseSchema,
  reverseImportRequestSchema,
  saveQuestionRequestSchema,
  saveTestRequestSchema,
  startImportRequestSchema,
  type BankQuestion,
  type BankQuestionSummary,
  type ManagedTest,
  type QuestionBlock,
  type QuestionContent,
  type QuestionImport,
  type TestContent,
} from "../../src/contracts/assessment";
import { courseItemActionSchema, courseItemsQuerySchema, type AvailableMaterials } from "../../src/contracts/materials";
import * as examples from "../../tests/support/learning-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { ReadingServer } from "./reading-server";
import { ok, read } from "./site-server";

const firstWords = (blocks: readonly QuestionBlock[] | null | undefined) => blocks?.find((block) => block.kind === "text")?.text.slice(0, 200) ?? null;
const marksOf = ({ parts }: QuestionContent) => parts.reduce((sum, { marks }) => sum + marks, 0);

/** The question bank, imports and tests of a tutor. */
export class QuestionsServer extends ReadingServer {
  /** Each with the content of its finished versions. */
  readonly questions: { item: BankQuestion; finished: QuestionContent[] }[] = [];
  readonly tests: { item: ManagedTest; finished: TestContent[] }[] = [];
  readonly imports: QuestionImport[] = [];
  /** What the check of the next file finds. */
  importResult: Partial<QuestionImport> = {};

  constructor(identity: IdentityServer) {
    super(identity);
    this.addQuestions();
    this.addImports();
    this.addTests();
  }

  addQuestion(content: QuestionContent, change: Partial<BankQuestion> = {}): BankQuestion {
    const item: BankQuestion = { ...examples.exampleQuestion, id: this.newId(), version: 1, latest: 1, hasChanges: false, isUsed: false, updatedAt: this.now(), content, ...change };
    this.questions.unshift({ item, finished: item.latest === null ? [] : Array.from({ length: item.latest }, () => content) });
    return item;
  }

  private summary({ content, ...item }: BankQuestion): BankQuestionSummary {
    const { subject, topic, difficulty, parts, stem } = content;
    const first = (language: "en" | "zh-HK") => firstWords(stem[language]) ?? firstWords(parts[0]?.prompt[language]);
    return { ...item, subject, topic, difficulty, kinds: parts.map(({ kind }) => kind), marks: marksOf(content), excerpt: { en: first("en"), "zh-HK": first("zh-HK") } };
  }

  private addQuestions() {
    const find = (context: BrowserContext, id: string) => {
      this.staff(context, "bankQuestion.edit");
      const found = this.questions.find(({ item }) => item.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      return found;
    };
    this.on("GET /bank-questions", ({ context, query }) => {
      this.staff(context, "bankQuestion.edit");
      const { subject, difficulty, kind, q, archived } = read(bankQuestionsQuerySchema, query);
      const items = this.questions
        .map(({ item }) => this.summary(item))
        .filter(
          (item) =>
            item.archived === archived &&
            (!subject || item.subject === subject) &&
            (!difficulty || item.difficulty === difficulty) &&
            (!kind || item.kinds.includes(kind)) &&
            (!q || JSON.stringify([item.excerpt, item.topic]).toLowerCase().includes(q.toLowerCase())),
        );
      return ok(bankQuestionsResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /bank-questions", ({ context, request }) => {
      this.staff(context, "bankQuestion.edit");
      const { content } = read(createQuestionRequestSchema, this.body(request));
      return ok(bankQuestionSchema, this.addQuestion(content, { latest: null }), 201);
    });
    this.on("GET /bank-questions/*", ({ context, parts: [id] }) => ok(bankQuestionSchema, find(context, id!).item));
    this.on("PUT /bank-questions/*", ({ context, request, parts: [id] }) => {
      const { item } = find(context, id!);
      const { version, content } = read(saveQuestionRequestSchema, this.body(request));
      if (version !== item.version || item.archived) throw new Refusal("CONFLICT");
      this.change(item, { content, hasChanges: item.latest !== null });
      return ok(bankQuestionSchema, item);
    });
    this.on("POST /bank-questions/*/actions", ({ context, request, parts: [id] }) => {
      const found = find(context, id!);
      const { item, finished } = found;
      const asked = read(questionActionRequestSchema, this.body(request));
      if (asked.version !== item.version) throw new Refusal("CONFLICT");
      if (asked.action === "finish" || asked.action === "correct") {
        finished.push(item.content);
        this.change(item, { latest: finished.length, hasChanges: false, isUsed: asked.action === "correct" });
      } else this.change(item, { archived: asked.action === "archive" });
      return ok(bankQuestionSchema, item);
    });
  }

  private addImports() {
    const find = (context: BrowserContext, id: string) => {
      this.staff(context, "bankQuestion.import");
      const found = this.imports.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      return found;
    };
    this.on("GET /question-imports", ({ context }) => {
      this.staff(context, "bankQuestion.import");
      const items = this.imports.map((one) => questionImportSchema.omit({ problems: true }).strip().parse(one));
      return ok(questionImportsResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /question-imports", ({ context, request }) => {
      this.staff(context, "bankQuestion.import");
      const { fileId } = read(startImportRequestSchema, this.body(request));
      const file = this.files.get(fileId);
      if (!file) throw new Refusal("NOT_FOUND");
      const started: QuestionImport = {
        ...examples.exampleImport,
        id: this.newId(),
        fileName: file.record.name,
        state: "checking",
        createdAt: this.now(),
        counts: { valid: 0, duplicate: 0, warning: 0, rejected: 0 },
        problems: [],
        hash: null,
      };
      this.imports.unshift(started);
      return ok(questionImportSchema, started, 201);
    });
    this.on("GET /question-imports/*", ({ context, parts: [id] }) => {
      const found = find(context, id!);
      const answer = { ...found };
      // It is ready when someone looks again.
      if (found.state === "checking") Object.assign(found, { version: found.version + 1, state: "checked", hash: "a".repeat(64) }, this.importResult);
      return ok(questionImportSchema, answer);
    });
    this.on("POST /question-imports/*/commit", ({ context, request, parts: [id] }) => {
      const found = find(context, id!);
      const { version, hash } = read(commitImportRequestSchema, this.body(request));
      if (version !== found.version || hash !== found.hash) throw new Refusal("CONFLICT");
      if (!found.canCommit) throw new Refusal("ACTION_FORBIDDEN");
      Object.assign(found, { version: version + 1, state: "committed", canCommit: false, canReverse: true });
      return ok(questionImportSchema, found);
    });
    this.on("POST /question-imports/*/reverse", ({ context, request, parts: [id] }) => {
      const found = find(context, id!);
      const { version } = read(reverseImportRequestSchema, this.body(request));
      if (version !== found.version) throw new Refusal("CONFLICT");
      Object.assign(found, { version: version + 1, state: "reversed", canReverse: false });
      return ok(questionImportSchema, found);
    });
  }

  private marksIn = (content: TestContent) =>
    content.questions.reduce((sum, { id, number }) => sum + marksOf(this.questions.find(({ item }) => item.id === id)!.finished[number - 1]!), 0);

  addTest(courseId: string, content: TestContent, change: Partial<ManagedTest> = {}): ManagedTest {
    const item: ManagedTest = { ...examples.exampleTest, id: this.newId(), courseId, version: 1, title: content.title, content, marks: this.marksIn(content), updatedAt: this.now(), latest: null, hasChanges: false, archived: false, ...change };
    this.tests.unshift({ item, finished: item.latest === null ? [] : [content] });
    return item;
  }

  private addTests() {
    const find = (context: BrowserContext, id: string) => {
      const found = this.tests.find(({ item }) => item.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      this.ownCourse(context, found.item.courseId, "course.edit");
      return found;
    };
    const checkQuestions = ({ questions }: TestContent) => {
      const isWrong = questions.some(({ id, number }) => !this.questions.find(({ item }) => item.id === id && !item.archived)?.finished[number - 1]);
      if (isWrong) throw new Refusal("VALIDATION_FAILED", [{ path: "content.questions", code: "INVALID_FORMAT" }]);
    };
    this.on("GET /managed-tests", ({ context, query }) => {
      const { courseId, archived } = read(courseItemsQuerySchema, query);
      this.ownCourse(context, courseId, "course.edit");
      const items = this.tests
        .filter(({ item }) => item.courseId === courseId && item.archived === archived)
        .map(({ item: { content, ...item } }) => ({ ...item, kind: content.kind, questions: content.questions.length }));
      return ok(managedTestsResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /managed-tests", ({ context, request }) => {
      const { courseId, content } = read(createTestRequestSchema, this.body(request));
      this.ownCourse(context, courseId, "course.edit");
      checkQuestions(content);
      return ok(managedTestSchema, this.addTest(courseId, content), 201);
    });
    this.on("GET /managed-tests/*", ({ context, parts: [id] }) => ok(managedTestSchema, find(context, id!).item));
    this.on("PUT /managed-tests/*", ({ context, request, parts: [id] }) => {
      const { item } = find(context, id!);
      const { version, content } = read(saveTestRequestSchema, this.body(request));
      if (version !== item.version || item.archived) throw new Refusal("CONFLICT");
      checkQuestions(content);
      this.change(item, { content, title: content.title, marks: this.marksIn(content), hasChanges: item.latest !== null });
      return ok(managedTestSchema, item);
    });
    this.on("POST /managed-tests/*/actions", ({ context, request, parts: [id] }) => {
      const { item, finished } = find(context, id!);
      const { action, version } = read(courseItemActionSchema, this.body(request));
      if (version !== item.version) throw new Refusal("CONFLICT");
      if (action === "finish") {
        finished.push(item.content);
        this.change(item, { latest: finished.length, hasChanges: false });
      } else {
        if (action === "archive" && this.inUse.has(item.id)) throw new Refusal("ACTION_FORBIDDEN");
        this.change(item, { archived: action === "archive" });
      }
      return ok(managedTestSchema, item);
    });
  }

  protected override otherMaterials(courseId: string): AvailableMaterials["items"] {
    return [
      ...super.otherMaterials(courseId),
      ...this.tests
        .filter(({ item }) => item.courseId === courseId && !item.archived)
        .map(({ item: { id, title, latest } }) => ({ kind: "test" as const, id, title, latest, isReady: latest !== null })),
    ];
  }

  protected override otherReview(id: string, number: number): MaterialReview | null {
    const found = this.tests.find(({ item }) => item.id === id);
    const content = found?.finished[number - 1];
    if (!found || !content) return super.otherReview(id, number);
    const questions = content.questions.map((named) => ({ ...named, content: this.questions.find(({ item }) => item.id === named.id)!.finished[named.number - 1]! }));
    return { kind: "test", number, test: { ...found.item, content }, questions };
  }
}
