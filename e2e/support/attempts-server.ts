import type { BrowserContext } from "@playwright/test";
import {
  attemptSchema,
  attemptsQuerySchema,
  attemptsResponseSchema,
  practiceTopicsResponseSchema,
  resultSchema,
  savedAnswerSchema,
  saveAnswerRequestSchema,
  selfMarkRequestSchema,
  startAttemptRequestSchema,
  testsQuerySchema,
  testsResponseSchema,
  type Answer,
  type Attempt,
  type PaperQuestion,
  type Result,
  type StudentTest,
} from "../../src/contracts/assessment";
import { localeQuerySchema } from "../../src/contracts/catalogue";
import * as examples from "../../tests/support/learning-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { QuestionsServer } from "./questions-server";
import { ok, read } from "./site-server";

type Kept = { attempt: Attempt; testId: string | null; result: Result | null; seconds: Map<string, number> };
type ResultPart = Result["questions"][number]["parts"][number];

const { learningIds } = examples;
const graceMilliseconds = 10_000;

/** The tests of a student: the list, an attempt with its answers, and the result. */
export class AttemptsServer extends QuestionsServer {
  /** One practice set and one mock test with a time limit. */
  studentTests: StudentTest[] = [
    { ...examples.exampleStudentTest, lastAttemptId: null },
    { ...examples.exampleStudentTest, id: "00000000-0000-4000-8000-000000000832", title: "Example mock test", kind: "mock", minutes: 40, questions: 2, attemptsLeft: 2, lastAttemptId: null },
  ];
  /** Every attempt has these questions. The second one takes files. */
  paper: PaperQuestion[] = [
    ...examples.exampleAttempt.questions,
    {
      id: "00000000-0000-4000-8000-000000000991",
      language: "en",
      stem: [{ kind: "text", text: "Think of a square." }],
      parts: [
        {
          part: { id: "00000000-0000-4000-8000-000000000992", kind: "written", marks: 3, prompt: [{ kind: "text", text: "Draw it and describe it." }], canAttach: true },
          answer: null,
          isFlagged: false,
          revision: 0,
        },
      ],
    },
  ];
  practiceTopics = [
    { subject: "mathematics", subjectName: "Mathematics", topic: "Quadratic equations", questions: 4 },
    { subject: "mathematics", subjectName: "Mathematics", topic: "Lines", questions: 2 },
  ];
  readonly attempts: Kept[] = [];
  /** A test makes the time limit this short. */
  lengthSeconds: number | null = null;
  /** The server's clock is this far from the computer's. */
  clockAhead = 0;

  constructor(identity: IdentityServer) {
    super(identity);
    this.addAttempts();
  }

  private time = () => Date.now() + this.clockAhead;
  private moment = (at = this.time()) => new Date(at).toISOString();
  private isLate = ({ endsAt }: Attempt) => endsAt !== null && this.time() > Date.parse(endsAt) + graceMilliseconds;

  /** An answer from another tab or device. */
  answerElsewhere(partId: string, answer: Answer) {
    const found = this.partOf(this.attempts[0]!, partId);
    Object.assign(found, { answer, revision: found.revision + 1 });
  }

  private partOf({ attempt }: Kept, partId: string) {
    const found = attempt.questions.flatMap(({ parts }) => parts).find(({ part }) => part.id === partId);
    if (!found) throw new Refusal("NOT_FOUND");
    return found;
  }

  private mark({ attempt, testId, seconds }: Kept, endedByTime: boolean): Result {
    const markPart = ({ part, answer }: PaperQuestion["parts"][number]): ResultPart => {
      const right = part.kind === "choice" ? { optionIds: [learningIds.rightOption], value: null } : part.kind === "number" ? { optionIds: [], value: "12" } : null;
      const isRight = answer?.kind === "choice" ? answer.optionIds.join() === learningIds.rightOption : answer?.kind === "number" && Number(answer.typed) === 12;
      const outcome = !answer ? "unanswered" : part.kind === "written" ? "notMarked" : isRight ? "right" : "wrong";
      return {
        id: part.id,
        part,
        answer,
        outcome,
        marks: outcome === "notMarked" ? null : isRight ? part.marks : 0,
        right,
        explanation: [{ kind: "text", text: "Take the square root: \\(\\sqrt{9} = 3\\)." }],
        guide: part.kind === "written" ? [{ kind: "text", text: "One mark for each step." }] : null,
        comment: null,
        seconds: seconds.get(part.id) ?? 0,
      };
    };
    const questions = attempt.questions.map(({ id, language, stem, parts }, index) => ({
      id,
      language,
      stem,
      topic: index === 0 ? "Quadratic equations" : "Shapes",
      lesson: index === 0 ? examples.exampleResult.questions[0]!.lesson : null,
      parts: parts.map(markPart),
    }));
    return this.counted({
      ...examples.exampleResult,
      attemptId: attempt.id,
      testId,
      title: attempt.title,
      submittedAt: this.moment(),
      endedByTime,
      extraPercent: attempt.extraPercent,
      questions,
      canRetry: testId !== null,
    });
  }

  private counted(result: Result): Result {
    const parts = result.questions.flatMap((question) => question.parts);
    const sum = (list: ResultPart[], value: (part: ResultPart) => number) => list.reduce((total, part) => total + value(part), 0);
    const written = parts.filter(({ part }) => part.kind === "written");
    const others = parts.filter(({ part }) => part.kind !== "written");
    const marks = sum(others, (part) => part.marks ?? 0);
    const outOf = sum(others, ({ part }) => part.marks);
    return {
      ...result,
      marks,
      outOf,
      selfMarks: sum(written, (part) => part.marks ?? 0),
      selfOutOf: sum(written, ({ part }) => part.marks),
      topics: outOf > 0 ? [{ topic: "Quadratic equations", marks, outOf }] : [],
    };
  }

  private addAttempts() {
    const find = (context: BrowserContext, id: string) => {
      this.learner(context);
      const found = this.attempts.find(({ attempt }) => attempt.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      // The first request after the end hands it in.
      if (!found.result && this.isLate(found.attempt)) finish(found, true);
      return found;
    };
    const finish = (kept: Kept, endedByTime: boolean) => {
      kept.attempt.state = "submitted";
      kept.result = this.mark(kept, endedByTime);
      const test = this.studentTests.find(({ id }) => id === kept.testId);
      if (test) Object.assign(test, { openAttemptId: null, lastAttemptId: kept.attempt.id });
      return kept.result;
    };
    this.on("GET /tests", ({ context, query }) => {
      this.learner(context, false);
      const { kind } = read(testsQuerySchema, query);
      const items = this.hasAccess ? this.studentTests.filter((test) => !kind || test.kind === kind) : [];
      return ok(testsResponseSchema, { items, nextCursor: null });
    });
    this.on("GET /practice-topics", ({ context, query }) => {
      read(localeQuerySchema, query);
      this.learner(context, false);
      return ok(practiceTopicsResponseSchema, { items: this.practiceTopics });
    });
    this.on("GET /attempts", ({ context, query }) => {
      read(attemptsQuerySchema, query);
      this.learner(context, false);
      const items = this.attempts.map(({ attempt: { id, title, startedAt }, result }) => ({
        id,
        title,
        state: result?.state ?? ("open" as const),
        startedAt,
        marks: result?.marks ?? null,
        outOf: result?.outOf ?? 2,
        canOpen: this.hasAccess,
      }));
      return ok(attemptsResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /attempts", ({ context, query, request }) => {
      read(localeQuerySchema, query);
      this.learner(context);
      const asked = read(startAttemptRequestSchema, this.body(request));
      const test = asked.from === "test" ? this.studentTests.find(({ id }) => id === asked.testId) : null;
      if (test === undefined) throw new Refusal("NOT_FOUND");
      if (test?.openAttemptId) throw new Refusal("CONFLICT");
      if (test?.attemptsLeft === 0) throw new Refusal("ACTION_FORBIDDEN");
      const extraPercent = asked.from === "test" ? asked.extraPercent : 0;
      const length = this.lengthSeconds ?? (test?.minutes ? test.minutes * 60 * (1 + extraPercent / 100) : null);
      const attempt: Attempt = {
        ...examples.exampleAttempt,
        id: this.newId(),
        title: test?.title ?? "Practice: Mathematics",
        startedAt: this.moment(),
        now: this.moment(),
        endsAt: length === null ? null : this.moment(this.time() + length * 1000),
        extraPercent,
        instructions: test?.kind === "mock" ? "Answer every question.\nShow your steps." : null,
        questions: structuredClone(asked.from === "practice" ? this.paper.slice(0, asked.count) : this.paper),
      };
      this.attempts.unshift({ attempt, testId: test?.id ?? null, result: null, seconds: new Map() });
      if (test) Object.assign(test, { openAttemptId: attempt.id, ...(test.attemptsLeft && { attemptsLeft: test.attemptsLeft - 1 }) });
      return ok(attemptSchema, attempt, 201);
    });
    this.on("GET /attempts/*", ({ context, query, parts: [id] }) => {
      read(localeQuerySchema, query);
      const { attempt, result } = find(context, id!);
      if (result) throw new Refusal("CONFLICT");
      return ok(attemptSchema, { ...attempt, now: this.moment() });
    });
    this.on("PUT /attempts/*/answers/*", ({ context, request, parts: [id, partId] }) => {
      const kept = find(context, id!);
      const { revision, answer, isFlagged, seconds } = read(saveAnswerRequestSchema, this.body(request));
      if (kept.result) throw new Refusal(this.isLate(kept.attempt) ? "ACTION_FORBIDDEN" : "CONFLICT");
      const part = this.partOf(kept, partId!);
      if (answer?.kind === "number" && !/^-?[\d,.]+$/.test(answer.typed)) throw new Refusal("VALIDATION_FAILED", [{ path: "answer.typed", code: "INVALID_FORMAT" }]);
      if (revision !== part.revision) throw new Refusal("CONFLICT");
      Object.assign(part, { answer, isFlagged, revision: revision + 1 });
      kept.seconds.set(partId!, (kept.seconds.get(partId!) ?? 0) + seconds);
      return ok(savedAnswerSchema, { partId: partId!, answer, isFlagged, revision: revision + 1, savedAt: this.moment() });
    });
    this.on("POST /attempts/*/submit", ({ context, query, parts: [id] }) => {
      read(localeQuerySchema, query);
      const kept = find(context, id!);
      const { endsAt } = kept.attempt;
      return ok(resultSchema, kept.result ?? finish(kept, endsAt !== null && this.time() >= Date.parse(endsAt)));
    });
    this.on("GET /attempts/*/result", ({ context, query, parts: [id] }) => {
      read(localeQuerySchema, query);
      const { result } = find(context, id!);
      if (!result) throw new Refusal("CONFLICT");
      return ok(resultSchema, result);
    });
    this.on("PUT /attempts/*/self-marks/*", ({ context, query, request, parts: [id, partId] }) => {
      read(localeQuerySchema, query);
      const kept = find(context, id!);
      const { marks } = read(selfMarkRequestSchema, this.body(request));
      const part = kept.result?.questions.flatMap(({ parts }) => parts).find((candidate) => candidate.id === partId);
      if (!kept.result || !part) throw new Refusal("NOT_FOUND");
      if (part.part.kind !== "written" || marks > part.part.marks) throw new Refusal("ACTION_FORBIDDEN");
      Object.assign(part, { marks, outcome: "selfMarked" });
      kept.result = this.counted(kept.result);
      return ok(resultSchema, kept.result);
    });
  }
}
