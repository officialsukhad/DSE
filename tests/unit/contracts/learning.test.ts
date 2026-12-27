import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as assessment from "../../../src/contracts/assessment";
import { courseDetailSchema } from "../../../src/contracts/catalogue";
import * as learning from "../../../src/contracts/learning";
import * as marking from "../../../src/contracts/marking";
import * as materials from "../../../src/contracts/materials";
import { courseDraftSchema } from "../../../src/contracts/publishing";
import { locales } from "../../../src/i18n/locales";
import { algebraDraft } from "../../support/catalogue-examples";
import * as examples from "../../support/learning-examples";

const { learningIds } = examples;
const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) => schema.safeParse(value).success;
const video = { kind: "video", id: learningIds.video };

describe("the shared examples", () => {
  it("are valid replies, and are not changed by checking them", () => {
    const replies = [
      ...locales.flatMap(
        (locale) =>
          [
            [learning.studentCourseSchema, examples.exampleStudentCourse(locale)],
            [learning.studentLessonSchema, examples.exampleLesson(locale)],
            [learning.studentDocumentSchema, examples.exampleStudentDocument(locale)],
          ] as const,
      ),
      [materials.fileSchema, examples.exampleFile],
      [materials.managedDocumentSchema, examples.exampleDocument],
      [materials.managedVideoSchema, examples.exampleVideo],
      [materials.videoPreviewSchema, examples.exampleVideoPreview],
      [learning.playbackSchema, examples.examplePlayback],
      [learning.noteSchema, examples.exampleNote],
      [learning.studentHomeSchema, examples.exampleHome],
      [learning.refundUsageSchema, examples.exampleUsage],
      [learning.doubtSchema, examples.exampleDoubt],
      [learning.managedDoubtSchema, examples.exampleManagedDoubt],
      [assessment.bankQuestionSchema, examples.exampleQuestion],
      [assessment.managedTestSchema, examples.exampleTest],
      [assessment.studentTestSchema, examples.exampleStudentTest],
      [assessment.questionImportSchema, examples.exampleImport],
      [assessment.attemptSchema, examples.exampleAttempt],
      [assessment.resultSchema, examples.exampleResult],
      [assessment.attemptSummarySchema, examples.exampleAttemptSummary],
      [assessment.mistakeSchema, examples.exampleMistake],
      [assessment.revisionTaskSchema, examples.exampleRevisionTask],
      [assessment.flashcardSchema, examples.exampleFlashcard],
      [marking.managedTaskSchema, examples.exampleTask],
      [marking.studentTaskSchema, examples.exampleStudentTask],
      [marking.writtenWorkSchema, examples.exampleWrittenWork],
      [marking.markingSchema, examples.exampleMarking],
      [marking.reportSchema, examples.exampleReport],
      [marking.managedReportSchema, examples.exampleManagedReport],
    ] as const;
    for (const [schema, reply] of replies) expect(schema.parse(reply)).toEqual(reply);
  });

  it("are never imported by the app", () => {
    const importers = readdirSync("src", { recursive: true, encoding: "utf8" }).filter(
      (file) => /\.tsx?$/.test(file) && readFileSync(join("src", file), "utf8").includes("learning-examples"),
    );
    expect(importers).toEqual([]);
  });
});

describe("answers", () => {
  it.each([
    ["the right options", { correctIds: [learningIds.rightOption] }],
    ["the right number", { answer: "12" }],
    ["the explanation", { explanation: [] }],
    ["the marking scheme", { guide: [] }],
  ])("a paper cannot carry %s", (_, extra) => {
    const question = examples.exampleAttempt.questions[0]!;
    for (const { part } of question.parts) {
      expect(accepts(assessment.paperPartSchema, part)).toBe(true);
      expect(accepts(assessment.paperPartSchema, { ...part, ...extra })).toBe(false);
    }
  });
});

describe("materials of a lesson", () => {
  const withMaterials = (list: unknown[]) => {
    const [first, ...others] = algebraDraft.modules;
    const [lesson, ...lessons] = first!.lessons;
    return { ...algebraDraft, modules: [{ ...first, lessons: [{ ...lesson, materials: list }, ...lessons] }, ...others] };
  };

  it("are part of a course draft, and an older draft without them still works", () => {
    expect(accepts(courseDraftSchema, algebraDraft)).toBe(true);
    expect(accepts(courseDraftSchema, withMaterials([video]))).toBe(true);
  });

  it("hold one video, and nothing twice", () => {
    expect(accepts(courseDraftSchema, withMaterials([video, video]))).toBe(false);
    expect(accepts(courseDraftSchema, withMaterials([video, { ...video, id: learningIds.document }]))).toBe(false);
  });

  it("have no place in the public outline", () => {
    const lesson = courseDetailSchema.shape.modules.element.shape.lessons.element;
    const shown = { id: learningIds.video, title: "Factorising", minutes: 45 };
    expect(accepts(lesson, shown)).toBe(true);
    expect(accepts(lesson, { ...shown, materials: [video] })).toBe(false);
  });
});

describe("identifiers and totals", () => {
  it("refuses an option or a criterion that is there twice", () => {
    const { content } = examples.exampleQuestion;
    const [choice, ...others] = content.parts;
    if (choice?.kind !== "choice") throw new Error("The example changed");
    const twice = { ...choice, options: [...choice.options, choice.options[0]] };
    expect(accepts(assessment.questionContentSchema, content)).toBe(true);
    expect(accepts(assessment.questionContentSchema, { ...content, parts: [twice, ...others] })).toBe(false);

    const task = examples.exampleTask.content;
    expect(accepts(marking.taskContentSchema, task)).toBe(true);
    expect(accepts(marking.taskContentSchema, { ...task, criteria: [...task.criteria, ...task.criteria] })).toBe(false);
  });

  it("allows a total above the most that one part can have", () => {
    const long = { marks: 1200.5, outOf: 1500 };
    expect(accepts(assessment.resultSchema, { ...examples.exampleResult, ...long })).toBe(true);
    expect(accepts(assessment.attemptSummarySchema, { ...examples.exampleAttemptSummary, ...long })).toBe(true);
    expect(accepts(marking.reportSchema, { ...examples.exampleReport, ...long })).toBe(true);
    expect(accepts(assessment.selfMarkRequestSchema, { marks: long.marks })).toBe(false);
  });
});

describe("the pages of a document", () => {
  const { id: fileId } = examples.exampleFile;
  const content = { title: examples.exampleDocument.title, language: "en" };
  const created = { ...content, courseId: examples.exampleDocument.courseId };
  const saved = { ...content, version: 1, change: "" };

  it.each([
    [fileId, 3, true],
    [null, null, true],
    [fileId, null, false],
    [null, 3, false],
  ])("with file %s and pages %s, a request is allowed: %s", (file, pages, allowed) => {
    expect(accepts(materials.createDocumentRequestSchema, { ...created, fileId: file, pages })).toBe(allowed);
    expect(accepts(materials.saveDocumentRequestSchema, { ...saved, fileId: file, pages })).toBe(allowed);
  });

  it("are in the reply exactly when the draft has a file", () => {
    const { exampleDocument: document } = examples;
    expect(accepts(materials.managedDocumentSchema, { ...document, file: null, pages: null })).toBe(true);
    expect(accepts(materials.managedDocumentSchema, { ...document, pages: null })).toBe(false);
    expect(accepts(materials.managedDocumentSchema, { ...document, file: null })).toBe(false);
  });
});

describe("the student's own writing", () => {
  it.each(["prompt", "guide", "exampleAnswer", "files", "criteria"])("cannot carry the task's %s", (field) => {
    expect(accepts(marking.writtenWorkSchema, { ...examples.exampleWrittenWork, [field]: [] })).toBe(false);
  });
});

describe("files and players", () => {
  const request = { purpose: "studentWork", name: "work.pdf", type: "application/pdf", bytes: 1000 };

  it("refuses a type or a size that its purpose does not allow", () => {
    expect(accepts(materials.newFileRequestSchema, request)).toBe(true);
    expect(accepts(materials.newFileRequestSchema, { ...request, type: "text/html" })).toBe(false);
    expect(accepts(materials.newFileRequestSchema, { ...request, bytes: 11 * 1024 * 1024 })).toBe(false);
  });

  it.each([
    ["https://iframe.mediadelivery.net/embed/1/a?token=b&expires=1", true],
    ["https://mediadelivery.net.example.com/embed/1/a", false],
    ["http://iframe.mediadelivery.net/embed/1/a", false],
  ])("a player at %s is allowed: %s", (embedUrl, allowed) => {
    expect(accepts(materials.playerSchema, { kind: "bunny", embedUrl })).toBe(allowed);
  });
});
