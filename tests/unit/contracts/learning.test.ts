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
      [assessment.mistakeSchema, examples.exampleMistake],
      [assessment.revisionTaskSchema, examples.exampleRevisionTask],
      [assessment.flashcardSchema, examples.exampleFlashcard],
      [marking.managedTaskSchema, examples.exampleTask],
      [marking.studentTaskSchema, examples.exampleStudentTask],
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
