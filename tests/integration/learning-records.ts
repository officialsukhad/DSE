import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { bankQuestionSchema, managedTestSchema, type BankPart, type BankQuestion, type ManagedTest, type QuestionContent, type TestContent } from "../../src/contracts/assessment";
import { managedDocumentSchema, managedVideoSchema, videoUploadResponseSchema, type ManagedDocument, type ManagedVideo, type Material } from "../../src/contracts/materials";
import type { CourseDraft, ManagedCourse } from "../../src/contracts/publishing";
import type { TestServer } from "./browser";
import { sendFile, type Sent } from "./file-records";
import { exampleQuestion, exampleTest } from "../support/learning-examples";
import { paidOrder } from "./order-records";
import { act, courseLike, draft, read, save, type Staff } from "./publishing-people";

/** Made-up lessons, made as a tutor makes them. */

export const names = (en: string) => ({ en, "zh-HK": `${en}（中文）` });

/** An MP4 that has a length and nothing to see. */
export function mp4(seconds = 600): Buffer {
  const header = Buffer.alloc(108);
  header.writeUInt32BE(108, 0);
  header.write("mvhd", 4);
  header.writeUInt32BE(1000, 20);
  header.writeUInt32BE(seconds * 1000, 24);
  return Buffer.concat([Buffer.from("\0\0\0\x18ftypmp42\0\0\0\0mp42isom"), header]);
}

export const vtt = (words = "A made-up line") => `WEBVTT\n\n00:00.000 --> 00:04.500\n${words}\n`;

export async function addVideo({ browser }: Staff, courseId: string, title = "Video", bytes = mp4()): Promise<ManagedVideo> {
  const { video } = await read(videoUploadResponseSchema, browser, "POST /videos", {
    courseId, title: names(title), fileName: "made-up.mp4", type: "video/mp4", bytes: bytes.length,
  });
  const sent = await browser.send("PUT /videos/[id]/bytes", bytes, { id: video.id, headers: { "Content-Type": "video/mp4" } });
  if (!sent.ok) throw new Error(`The video was refused with ${sent.status}`);
  return read(managedVideoSchema, browser, "GET /videos/[id]", undefined, { id: video.id });
}

export const actOnDocument = ({ browser }: Staff, { id, version }: Pick<ManagedDocument, "id" | "version">, action: "finish" | "archive" | "unarchive") =>
  read(managedDocumentSchema, browser, "POST /managed-documents/[id]/actions", { action, version }, { id });

export async function addDocument(owner: Staff, courseId: string, title = "Notes", sent: Partial<Sent> = {}): Promise<ManagedDocument> {
  const file = await sendFile(owner.browser, { purpose: "document", ...sent });
  const created = await read(managedDocumentSchema, owner.browser, "POST /managed-documents", {
    courseId, title: names(title), language: "en", fileId: file.id, pages: 3,
  });
  return actOnDocument(owner, created, "finish");
}

/** The next finished version, with another file. */
export async function changeDocument(owner: Staff, { id, version }: ManagedDocument, change = "Page 2 is new", sent: Partial<Sent> = {}): Promise<ManagedDocument> {
  const file = await sendFile(owner.browser, { purpose: "document", ...sent });
  const saved = await read(managedDocumentSchema, owner.browser, "PUT /managed-documents/[id]", {
    version, title: names("Notes"), language: "en", fileId: file.id, pages: 4, change,
  }, { id });
  return actOnDocument(owner, saved, "finish");
}

/** A course whose draft exists, so that items can belong to it. */
export const startCourse = (owner: Staff, slug: string, changes: Partial<CourseDraft> = {}): Promise<ManagedCourse> => draft(owner, courseLike(slug, changes));

/** The same course with these materials in its first lessons, one list for each lesson. */
export function withMaterials(content: CourseDraft, ...lists: Material[][]): CourseDraft {
  let place = 0;
  return {
    ...content,
    modules: content.modules.map((part) => ({
      ...part,
      lessons: part.lessons.map((lesson) => {
        const materials = lists[place++];
        return materials ? { ...lesson, materials } : lesson;
      }),
    })),
  };
}

export const lessonsOf = ({ content }: ManagedCourse) => content.modules.flatMap(({ lessons }) => lessons);

/** Saves these materials and takes the course through approval, so that students see it. */
export async function publishWith(owner: Staff, admin: Staff, course: ManagedCourse, ...lists: Material[][]): Promise<ManagedCourse> {
  const saved = await save(owner, course, withMaterials(course.content, ...lists));
  return act(admin, await act(admin, await act(owner, saved, "submit"), "approve"), "publish");
}

/** Buys the course, without the steps of a payment. */
export const giveCourse = (server: TestServer, person: string, course: string) => paidOrder(server, person, [{ course }]);
/** As a refund does. */
export const takeCourse = (server: TestServer, line: string) => server.sql("select app.end_access($1)", [line]);

export const words = (text: string) => ({ en: [{ kind: "text" as const, text }], "zh-HK": [{ kind: "text" as const, text: `${text}（中文）` }] });

/** The example's question with identifiers of its own. */
export function questionLike(changes: Partial<QuestionContent> = {}): QuestionContent {
  const parts = exampleQuestion.content.parts.map((part): BankPart => {
    if (part.kind !== "choice") return { ...part, id: randomUUID() };
    const options = part.options.map(({ content }) => ({ id: randomUUID(), content }));
    return { ...part, id: randomUUID(), options, correctIds: [options[1]!.id] };
  });
  return { ...exampleQuestion.content, parts, ...changes };
}

export const actOnQuestion = ({ browser }: Staff, { id, version }: Pick<BankQuestion, "id" | "version">, action: "finish" | "archive" | "unarchive" | "correct") =>
  read(bankQuestionSchema, browser, "POST /bank-questions/[id]/actions", { action, version, ...(action === "correct" && { reason: "The key was wrong" }) }, { id });
export const saveQuestion = ({ browser }: Staff, { id, version }: BankQuestion, content: QuestionContent) =>
  read(bankQuestionSchema, browser, "PUT /bank-questions/[id]", { version, content }, { id });

/** A finished question. */
export async function addQuestion(owner: Staff, changes: Partial<QuestionContent> = {}): Promise<BankQuestion> {
  return actOnQuestion(owner, await read(bankQuestionSchema, owner.browser, "POST /bank-questions", { content: questionLike(changes) }), "finish");
}

export const actOnTest = ({ browser }: Staff, { id, version }: Pick<ManagedTest, "id" | "version">, action: "finish" | "archive" | "unarchive") =>
  read(managedTestSchema, browser, "POST /managed-tests/[id]/actions", { action, version }, { id });

/** A finished test with the newest version of these questions. */
export async function addTest(owner: Staff, courseId: string, questions: readonly BankQuestion[], changes: Partial<TestContent> = {}): Promise<ManagedTest> {
  const content = { ...exampleTest.content, questions: questions.map(({ id, latest }) => ({ id, number: latest! })), ...changes };
  return actOnTest(owner, await read(managedTestSchema, owner.browser, "POST /managed-tests", { courseId, content }), "finish");
}

/**
 * Runs the jobs, and waits until every correction is done. A correction also wakes the jobs after its reply. If those
 * hold it, the ones here leave it to them and return before it is saved.
 */
export async function markAgain(server: TestServer): Promise<void> {
  await (await import("../../src/server/jobs/run")).runJobs();
  await expect.poll(() => server.sql("select from app.question_corrections where done_at is null"), { timeout: 10_000 }).toEqual([]);
}
