import { createHmac, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { materialReviewSchema } from "../../src/contracts/material-review";
import {
  availableMaterialsSchema, managedDocumentSchema, managedDocumentsResponseSchema, managedVideoSchema, managedVideosResponseSchema, videoPreviewSchema,
  videoUploadResponseSchema, type ManagedVideo, type Material,
} from "../../src/contracts/materials";
import type { ManagedCourse } from "../../src/contracts/publishing";
import { Browser, logLines, registerFully, startServer, type TestServer } from "./browser";
import { pdf, sendFile } from "./file-records";
import { actOnDocument, addDocument, addVideo, changeDocument, giveCourse, lessonsOf, mp4, names, publishWith, startCourse, takeCourse, vtt, withMaterials } from "./learning-records";
import { act, managed, read, refreshProof, refusal, save, sendAction, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let tutor: Staff;
let otherTutor: Staff;
let admin: Staff;
let student: Browser;
let person: string;
let count = 0;

beforeAll(async () => {
  server = await startServer();
  tutor = await staffMember(server, "material-tutor@example.invalid", "tutor");
  otherTutor = await staffMember(server, "material-other@example.invalid", "tutor");
  admin = await staffMember(server, "material-admin@example.invalid", "admin");
  student = await registerFully(server, "material-student@example.invalid");
  person = await idOf(server, "material-student@example.invalid");
});
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const course = (owner = tutor) => startCourse(owner, `materials-${++count}`);
const content = (browser: Browser, id: string, query = "") => browser.send("GET /files/[id]/content", undefined, { id, query });
const review = (browser: Browser, id: string, materialId: string, number?: number) =>
  browser.send("GET /managed-courses/[id]/materials/[materialId]", undefined, { id, parts: { materialId }, query: number ? `?number=${number}` : "" });
const preview = (browser: Browser, id: string) => browser.send("POST /videos/[id]/preview", undefined, { id });
const setCaptions = (video: ManagedVideo, language: string, words: string, who = tutor) =>
  who.browser.send("PUT /videos/[id]/captions/[language]", { vtt: vtt(words) }, { id: video.id, parts: { language } });
const asDocument = (id: string, number = 1, canDownload = false): Material => ({ kind: "document", id, number, canDownload });
const asVideo = ({ id }: { id: string }): Material => ({ kind: "video", id });
const run = async () => (await import("../../src/server/jobs/run")).runJobs();

describe("a video", () => {
  const start = (courseId: string, key?: string, browser = tutor.browser) =>
    browser.send("POST /videos", { courseId, title: names("Made up"), fileName: "a.mp4", type: "video/mp4", bytes: mp4().length }, { key });

  it("waits for its file, is ready when the company says so, and is made once", async () => {
    const { id: courseId } = await course();
    const key = randomUUID();
    const { video, upload } = videoUploadResponseSchema.parse(await (await start(courseId, key)).json());
    expect(video).toMatchObject({ state: "waiting", durationSeconds: null, captions: [], chapters: [], version: 1 });
    expect(upload).toMatchObject({ kind: "put", url: `http://localhost:3000/api/v1/videos/${video.id}/bytes` });
    expect(videoUploadResponseSchema.parse(await (await start(courseId, key)).json()).video.id).toBe(video.id);
    expect(await refusal(preview(tutor.browser, video.id))).toBe("CONFLICT");

    const view = () => read(managedVideoSchema, tutor.browser, "GET /videos/[id]", undefined, { id: video.id });
    expect((await view()).state).toBe("waiting");
    expect((await tutor.browser.send("PUT /videos/[id]/bytes", mp4(90), { id: video.id })).status).toBe(204);
    // The company was asked a moment ago.
    expect((await view()).state).toBe("waiting");
    await server.sql("update app.videos set asked_at = now() - interval '31 seconds'");
    expect(await view()).toMatchObject({ state: "ready", durationSeconds: 90 });
    expect(await refusal(tutor.browser.send("POST /videos/[id]/upload", undefined, { id: video.id }))).toBe("CONFLICT");
    expect(await refusal(tutor.browser.send("PUT /videos/[id]/bytes", mp4(5), { id: video.id }))).toBe("CONFLICT");

    const { player } = await read(videoPreviewSchema, tutor.browser, "POST /videos/[id]/preview", undefined, { id: video.id });
    if (player.kind !== "simulated") throw new Error("Another company answered");
    const [, reference, query] = /simulated-videos\/([^?]+)(\?.*)$/.exec(player.src)!;
    const play = (changed: string, headers = {}) => new Browser().send("GET /simulated-videos/[id]", undefined, { id: reference, query: changed, headers });
    const part = await play(query!, { Range: "bytes=4-7" });
    expect([part.status, await part.text(), part.headers.get("Content-Type")]).toEqual([206, "ftyp", "video/mp4"]);
    for (const wrong of ["", query!.replace(/token=../, "token=00"), query!.replace(/expires=\d+/, "expires=9999999999")]) expect(await refusal(play(wrong))).toBe("NOT_FOUND");
  });

  it("belongs to its tutor alone", async () => {
    const { id: courseId } = await course();
    const video = await addVideo(tutor, courseId);
    for (const { browser } of [otherTutor, admin]) {
      expect(await refusal(start(courseId, undefined, browser))).toBe("NOT_FOUND");
      expect(await refusal(browser.send("GET /videos", undefined, { query: `?courseId=${courseId}` }))).toBe("NOT_FOUND");
      expect(await refusal(browser.send("GET /videos/[id]", undefined, { id: video.id }))).toBe("NOT_FOUND");
      expect(await refusal(browser.send("PUT /videos/[id]", { version: 1, title: names("Taken"), chapters: [] }, { id: video.id }))).toBe("NOT_FOUND");
      expect(await refusal(browser.send("POST /videos/[id]/upload", undefined, { id: video.id }))).toBe("NOT_FOUND");
      expect(await refusal(preview(browser, video.id))).toBe("NOT_FOUND");
    }
    expect(await refusal(start(courseId, undefined, student))).toBe("FORBIDDEN");
    const { items } = await read(managedVideosResponseSchema, tutor.browser, "GET /videos", undefined, { query: `?courseId=${courseId}` });
    expect(items.map(({ id }) => id)).toEqual([video.id]);
  });

  it("is saved by version, and chapters lie inside it", async () => {
    const video = await addVideo(tutor, (await course()).id);
    const put = (version: number, title: string, atSeconds = 10) =>
      tutor.browser.send("PUT /videos/[id]", { version, title: names(title), chapters: [{ atSeconds, title: names("Chapter") }] }, { id: video.id });
    expect((await put(1, "First")).status).toBe(200);
    expect((await put(1, "First")).status).toBe(200);
    expect(await refusal(put(1, "Second"))).toBe("CONFLICT");
    expect(await refusal(put(2, "Second", 600))).toBe("VALIDATION_FAILED, chapters.0.atSeconds INVALID_FORMAT");
    const both = await Promise.all([put(2, "Second"), put(2, "Third")]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it("starts again after a failure, with a new video at the company", async () => {
    const { id: courseId } = await course();
    const { video } = videoUploadResponseSchema.parse(await (await start(courseId)).json());
    const reference = async () => (await server.sql<{ reference: string }>("select reference from app.videos where id = $1", [video.id]))[0]!.reference;
    const first = await reference();
    await server.sql("select app.apply_video_report('simulated', $1, 'failed', null)", [first]);
    expect(await read(managedVideoSchema, tutor.browser, "GET /videos/[id]", undefined, { id: video.id })).toMatchObject({ state: "failed" });
    const again = await Promise.all([1, 2].map(() => tutor.browser.send("POST /videos/[id]/upload", undefined, { id: video.id })));
    expect(again.map(({ status }) => status)).toEqual([200, 200]);
    expect(await reference()).not.toBe(first);
    // What the company still says about the old one changes nothing.
    expect(await server.sql("select app.apply_video_report('simulated', $1, 'ready', 5) as outcome", [first])).toEqual([{ outcome: "unknown" }]);
  });

  it("answers PROVIDER_UNAVAILABLE when the company does not, and a repeat then works", async () => {
    const { id: courseId } = await course();
    const company = await import("../../src/server/videos/company");
    const real = company.videoCompany()!;
    vi.spyOn(company, "videoCompany").mockReturnValueOnce(real).mockReturnValueOnce({ ...real, create: () => Promise.reject(new Error("made up")) });
    const key = randomUUID();
    expect(await refusal(start(courseId, key))).toBe("PROVIDER_UNAVAILABLE");
    expect((await start(courseId, key)).status).toBe(201);
    expect(await server.sql("select count(*)::integer as count from app.videos where course_id = $1", [courseId])).toEqual([{ count: 1 }]);
  });

  it("changes by a signed message, and then only as the company answers", async () => {
    const { keyed } = await import("../../src/server/keyed");
    const { video } = videoUploadResponseSchema.parse(await (await start((await course()).id)).json());
    await tutor.browser.send("PUT /videos/[id]/bytes", mp4(33), { id: video.id });
    const [{ reference }] = (await server.sql<{ reference: string }>("select reference from app.videos where id = $1", [video.id])) as [{ reference: string }];
    const body = { VideoLibraryId: 1, VideoGuid: reference, Status: 5 };
    const send = (key: string) =>
      new Browser().send("POST /video-messages", body, {
        headers: {
          Origin: "https://elsewhere.example.invalid", "X-BunnyStream-Signature-Version": "v1", "X-BunnyStream-Signature-Algorithm": "hmac-sha256",
          "X-BunnyStream-Signature": createHmac("sha256", key).update(JSON.stringify(body)).digest("hex"),
        },
      });
    expect(await refusal(send("wrong"))).toBe("ACTION_FORBIDDEN");
    const [{ state }] = (await server.sql<{ state: string }>("select state from app.videos where id = $1", [video.id])) as [{ state: string }];
    expect(state).toBe("waiting");
    // It said failed, but the company itself says that it is ready.
    for (let time = 0; time < 2; time += 1) expect((await send(keyed("simulatedVideoMessages"))).status).toBe(200);
    expect(await server.sql("select state, seconds from app.videos where id = $1", [video.id])).toEqual([{ state: "ready", seconds: 33 }]);
    expect(await server.sql("select app.apply_video_report('simulated', $1, 'ready', 99) as outcome", [reference])).toEqual([{ outcome: "changed" }]);
    expect(await server.sql("select seconds from app.videos where id = $1", [video.id])).toEqual([{ seconds: 33 }]);
  });

  it("has captions that are read and removed", async () => {
    const video = await addVideo(tutor, (await course()).id);
    expect(managedVideoSchema.parse(await (await setCaptions(video, "zh-HK", "一")).json()).captions).toEqual(["zh-HK"]);
    expect(managedVideoSchema.parse(await (await setCaptions(video, "en", "one")).json()).captions).toEqual(["en", "zh-HK"]);
    expect(await refusal(tutor.browser.send("PUT /videos/[id]/captions/[language]", { vtt: "nothing" }, { id: video.id, parts: { language: "en" } }))).toBe("VALIDATION_FAILED, vtt INVALID_FORMAT");
    expect(await refusal(setCaptions(video, "fr", "un"))).toBe("NOT_FOUND");
    expect(await refusal(setCaptions(video, "en", "taken", otherTutor))).toBe("NOT_FOUND");
    for (let time = 0; time < 2; time += 1) {
      const response = await tutor.browser.send("DELETE /videos/[id]/captions/[language]", undefined, { id: video.id, parts: { language: "en" } });
      expect(managedVideoSchema.parse(await response.json()).captions).toEqual(["zh-HK"]);
    }
  });
});

describe("captions at the company", () => {
  it("that are refused go behind the others", async () => {
    const start = await course();
    const videos = [await addVideo(tutor, start.id, "One"), await addVideo(tutor, start.id, "Two")].sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const video of videos) await setCaptions(video, "en", "words");
    const company = await import("../../src/server/videos/company");
    const [first] = await server.sql<{ reference: string }>("select reference from app.videos where id = $1", [videos[0]!.id]);
    const asked: string[] = [];
    const real = company.videoCompany()!;
    vi.spyOn(company, "videoCompany").mockReturnValue({ ...real, setCaptions: (reference: string) => {
      asked.push(reference);
      return reference === first!.reference ? Promise.reject(new Error("not known")) : Promise.resolve();
    } });
    await publishWith(tutor, admin, start, ...videos.map((video) => [asVideo(video)]));
    await run();
    await expect.poll(async () => (await server.sql("select video_id from app.sent_captions where cues is not null and video_id = any($1)", [videos.map(({ id }) => id)]))).toEqual([{ video_id: videos[1]!.id }]);
    await run();
    expect(new Set(asked).size).toBe(2);
    expect(asked.filter((reference) => reference === first!.reference)).toHaveLength(1);
    await server.sql("update app.sent_captions set taken_until = now() - interval '1 second' where taken_until is not null");
    await run();
    expect(asked.filter((reference) => reference === first!.reference)).toHaveLength(2);
    vi.restoreAllMocks();
  });
});

describe("a document", () => {
  it("has a draft and finished versions that never change", async () => {
    const { id: courseId } = await course();
    const empty = await read(managedDocumentSchema, tutor.browser, "POST /managed-documents", { courseId, title: names("Notes"), language: "zh-HK", fileId: null, pages: null });
    expect(empty).toMatchObject({ latest: null, hasChanges: true, file: null, pages: null, versions: [] });
    expect(await refusal(tutor.browser.send("POST /managed-documents/[id]/actions", { action: "finish", version: 1 }, { id: empty.id }))).toBe("VALIDATION_FAILED, fileId REQUIRED");

    const first = await addDocument(tutor, courseId);
    expect(first).toMatchObject({ latest: 1, hasChanges: false, pages: 3, versions: [{ number: 1, pages: 3, change: "" }] });
    expect(await refusal(tutor.browser.send("POST /managed-documents/[id]/actions", { action: "finish", version: first.version }, { id: first.id }))).toBe("CONFLICT");
    const second = await changeDocument(tutor, first);
    expect(second.pages).toBe(4);
    expect(second.versions).toMatchObject([{ number: 2, pages: 4, change: "Page 2 is new" }, { number: 1, fileId: first.file!.id }]);
    await expect(server.sql("update app.item_versions set content = '{}'")).rejects.toMatchObject({ code: "23514" });
    await expect(server.sql("delete from app.item_versions")).rejects.toMatchObject({ code: "23514" });
    // The file of the older version is still in use.
    expect(await server.sql("select unused_since from app.files where id = $1", [first.file!.id])).toEqual([{ unused_since: null }]);
  });

  it("is saved by version, with a ready file of the same tutor", async () => {
    const document = await addDocument(tutor, (await course()).id);
    const put = (version: number, fileId: string, title = "Notes") =>
      tutor.browser.send("PUT /managed-documents/[id]", { version, title: names(title), language: "en", fileId, pages: 1, change: "" }, { id: document.id });
    const theirs = await sendFile(otherTutor.browser, { purpose: "document" });
    const picture = await sendFile(tutor.browser, { purpose: "questionPicture" });
    for (const id of [theirs.id, picture.id, randomUUID()]) expect(await refusal(put(document.version, id))).toBe("VALIDATION_FAILED, fileId INVALID_FORMAT");
    const own = document.file!.id;
    expect((await put(document.version, own, "New")).status).toBe(200);
    expect((await put(document.version, own, "New")).status).toBe(200);
    expect(await refusal(put(document.version, own, "Newer"))).toBe("CONFLICT");
  });

  it("belongs to its tutor alone, in every request", async () => {
    const { id: courseId } = await course();
    const document = await addDocument(tutor, courseId);
    for (const { browser } of [otherTutor]) {
      expect(await refusal(browser.send("GET /managed-documents", undefined, { query: `?courseId=${courseId}` }))).toBe("NOT_FOUND");
      expect(await refusal(browser.send("GET /managed-documents/[id]", undefined, { id: document.id }))).toBe("NOT_FOUND");
      expect(await refusal(browser.send("POST /managed-documents", { courseId, title: names("Taken"), language: "en", fileId: null, pages: null }))).toBe("NOT_FOUND");
      expect(await refusal(browser.send("POST /managed-documents/[id]/actions", { action: "archive", version: document.version }, { id: document.id }))).toBe("NOT_FOUND");
      expect(await refusal(browser.send("GET /managed-courses/[id]/materials", undefined, { id: courseId }))).toBe("NOT_FOUND");
      expect(await refusal(review(browser, courseId, document.id))).toBe("NOT_FOUND");
      expect(await refusal(content(browser, document.file!.id))).toBe("NOT_FOUND");
    }
    expect(await refusal(admin.browser.send("GET /managed-documents/[id]", undefined, { id: document.id }))).toBe("FORBIDDEN");
    await actOnDocument(tutor, document, "archive");
    const list = (archived: boolean) => read(managedDocumentsResponseSchema, tutor.browser, "GET /managed-documents", undefined, { query: `?courseId=${courseId}&archived=${archived}` });
    expect([(await list(false)).items.length, (await list(true)).items.length]).toEqual([0, 1]);
  });
});

describe("what a lesson holds", () => {
  const problems = async (owner: Staff, start: ManagedCourse, ...lists: Material[][]) => {
    const saved = await save(owner, start, withMaterials(start.content, ...lists));
    const response = await sendAction(owner, saved, "submit");
    return response.ok ? "submitted" : refusal(response);
  };
  const first = "VALIDATION_FAILED, modules.0.lessons.0.materials INVALID_FORMAT";

  it("must be finished, ready, not archived, and of this course", async () => {
    const [here, there] = [await course(), await course()];
    const [document, elsewhere, video] = [await addDocument(tutor, here.id), await addDocument(tutor, there.id), await addVideo(tutor, here.id)];
    const unfinished = await read(managedDocumentSchema, tutor.browser, "POST /managed-documents", { courseId: here.id, title: names("Draft"), language: "en", fileId: null, pages: null });
    const waiting = videoUploadResponseSchema.parse(await (await tutor.browser.send("POST /videos", { courseId: here.id, title: names("W"), fileName: "a", type: "video/webm", bytes: 9 })).json()).video;
    for (const material of [asDocument(document.id, 2), asDocument(elsewhere.id), { kind: "test", id: document.id, number: 1 } as const, asVideo(document), asDocument(unfinished.id), asDocument(video.id), asVideo(waiting)]) {
      expect(await problems(tutor, await managed(tutor, here.id), [material])).toBe(first);
    }
    await actOnDocument(tutor, document, "archive");
    expect(await problems(tutor, await managed(tutor, here.id), [asDocument(document.id)])).toBe(first);
    expect(await problems(tutor, await managed(tutor, here.id), [asVideo(video)])).toBe("submitted");
  });

  it("is the same in every lesson, and the later lesson is named", async () => {
    const start = await course();
    const document = await changeDocument(tutor, await addDocument(tutor, start.id));
    const second = "VALIDATION_FAILED, modules.0.lessons.1.materials INVALID_FORMAT";
    expect(await problems(tutor, start, [asDocument(document.id, 2)], [asDocument(document.id, 1)])).toBe(second);
    expect(await problems(tutor, await managed(tutor, start.id), [asDocument(document.id, 2)], [asDocument(document.id, 2, true)])).toBe(second);
    expect(await problems(tutor, await managed(tutor, start.id), [asDocument(document.id, 2)], [asDocument(document.id, 2)])).toBe("submitted");
  });

  it("cannot be archived while a working or published version names it, also when both happen at once", async () => {
    const start = await course();
    const [document, video] = [await addDocument(tutor, start.id), await addVideo(tutor, start.id)];
    const live = await publishWith(tutor, admin, start, [asDocument(document.id), asVideo(video)]);
    const archive = (version = document.version) => tutor.browser.send("POST /managed-documents/[id]/actions", { action: "archive", version }, { id: document.id });
    expect(await refusal(archive())).toBe("ACTION_FORBIDDEN");
    expect(await refusal(tutor.browser.send("POST /videos/[id]/actions", { action: "archive", version: video.version }, { id: video.id }))).toBe("ACTION_FORBIDDEN");
    await act(admin, live, "withdraw", { note: "Made up" });
    // Its students keep the withdrawn version.
    expect(await refusal(archive())).toBe("ACTION_FORBIDDEN");

    const other = await course();
    const second = await addDocument(tutor, other.id);
    const saved = await save(tutor, other, withMaterials(other.content, []));
    const both = await Promise.all([
      tutor.browser.send("PUT /managed-courses/[id]/draft", { version: saved.version, content: withMaterials(other.content, [asDocument(second.id)]) }, { id: other.id }),
      tutor.browser.send("POST /managed-documents/[id]/actions", { action: "archive", version: second.version }, { id: second.id }),
    ]);
    if (both[1].ok) expect(await refusal(sendAction(tutor, await managed(tutor, other.id), "submit"))).toBe(first);
    else expect(await refusal(both[1])).toBe("ACTION_FORBIDDEN");
  });

  it("is listed for the tutor", async () => {
    const start = await course();
    const [document, video] = [await addDocument(tutor, start.id), await addVideo(tutor, start.id)];
    const { items } = await read(availableMaterialsSchema, tutor.browser, "GET /managed-courses/[id]/materials", undefined, { id: start.id });
    expect(items).toEqual([
      { kind: "video", id: video.id, title: video.title, latest: null, isReady: true },
      { kind: "document", id: document.id, title: document.title, latest: 1, isReady: true },
    ]);
  });
});

describe("approval", () => {
  it("opens for a Super admin exactly what the course names, with the captions of that moment", async () => {
    const start = await course();
    const document = await addDocument(tutor, start.id, "Notes", { bytes: pdf("first") });
    const [video, unused] = [await addVideo(tutor, start.id, "Kept title"), await addDocument(tutor, start.id, "Unused")];
    await setCaptions(video, "en", "kept words");
    const saved = await save(tutor, start, withMaterials(start.content, [asDocument(document.id), asVideo(video)]));
    const submitted = await act(tutor, saved, "submit");
    // The tutor goes on working.
    const second = await changeDocument(tutor, document);
    const now = await read(managedVideoSchema, tutor.browser, "GET /videos/[id]", undefined, { id: video.id });
    await read(managedVideoSchema, tutor.browser, "PUT /videos/[id]", { version: now.version, title: names("New title"), chapters: [] }, { id: video.id });
    await setCaptions(video, "en", "new words");

    const seen = materialReviewSchema.parse(await (await review(admin.browser, start.id, document.id)).json());
    expect(seen).toMatchObject({ kind: "document", number: 1, fileId: document.file!.id, document: { file: { name: "made-up" }, versions: [{ number: 1 }] } });
    expect(await (await content(admin.browser, document.file!.id)).text()).toBe(pdf("first").toString());
    expect((await admin.browser.send("GET /files/[id]", undefined, { id: document.file!.id })).status).toBe(200);
    expect(await refusal(review(admin.browser, start.id, document.id, 2))).toBe("NOT_FOUND");
    expect(await refusal(content(admin.browser, second.file!.id))).toBe("NOT_FOUND");
    expect(await refusal(review(admin.browser, start.id, unused.id))).toBe("NOT_FOUND");
    expect(await refusal(review(admin.browser, randomUUID(), document.id))).toBe("NOT_FOUND");

    const kept = materialReviewSchema.parse(await (await review(admin.browser, start.id, video.id)).json());
    expect(kept).toMatchObject({ kind: "video", video: { title: names("Kept title"), captions: ["en"] } });
    const words = async (who: Staff) => (videoPreviewSchema.parse(await (await preview(who.browser, video.id)).json())).transcripts.map(({ cues }) => cues[0]!.text);
    expect([await words(admin), await words(tutor)]).toEqual([["kept words"], ["new words"]]);

    // Taken back and submitted again, the course has the new ones.
    await act(tutor, await act(tutor, submitted, "takeBack"), "submit");
    expect(await words(admin)).toEqual(["new words"]);
  });

  it("gives the company captions only once they are published", async () => {
    const start = await course();
    const video = await addVideo(tutor, start.id);
    await setCaptions(video, "en", "first words");
    const company = await import("../../src/server/videos/company");
    const sent: [string, string | undefined][] = [];
    const real = company.videoCompany()!;
    const spy = vi.spyOn(company, "videoCompany").mockReturnValue({ ...real, setCaptions: (_, language, cues) => Promise.resolve(void sent.push([language, cues?.[0]?.text])) });
    try {
      const saved = await save(tutor, start, withMaterials(start.content, [asVideo(video)]));
      const approved = await act(admin, await act(tutor, saved, "submit"), "approve");
      await run();
      expect(sent).toEqual([]);
      const live = await act(admin, approved, "publish");
      // Publishing wakes the jobs too, and each caption still goes once.
      await Promise.all([run(), run()]);
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      await run();
      expect(sent).toEqual([["en", "first words"]]);
      await setCaptions(video, "zh-HK", "未批准");
      await tutor.browser.send("DELETE /videos/[id]/captions/[language]", undefined, { id: video.id, parts: { language: "en" } });
      await run();
      expect(sent).toHaveLength(1);
      await publishWith(tutor, admin, live, [asVideo(video)]);
      await run();
      await vi.waitFor(() => expect(sent).toHaveLength(3));
      expect(sent.slice(1)).toEqual([["en", undefined], ["zh-HK", "未批准"]]);
    } finally {
      spy.mockRestore();
    }
  });

  it("a withdrawn version that comes back at a set time keeps the copies it was approved with", async () => {
    const start = await course();
    const video = await addVideo(tutor, start.id, "Approved title");
    const live = await publishWith(tutor, admin, start, [asVideo(video)]);
    const now = await read(managedVideoSchema, tutor.browser, "GET /videos/[id]", undefined, { id: video.id });
    await read(managedVideoSchema, tutor.browser, "PUT /videos/[id]", { version: now.version, title: names("Not approved"), chapters: [] }, { id: video.id });
    const withdrawn = await act(admin, live, "withdraw", { note: "Made up" });
    await act(admin, withdrawn, "publish", { publishAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect(await server.sql("select number, title ->> 'en' as title from app.course_version_videos where course_id = $1 order by number", [start.id])).toEqual([
      { number: 1, title: "Approved title" }, { number: 2, title: "Approved title" },
    ]);
  });
});

describe("a student", () => {
  it("reads a file only with access, and only what the published version names", async () => {
    const start = await course();
    const document = await addDocument(tutor, start.id, "Notes", { bytes: pdf("one") });
    const file = document.file!.id;
    const live = await publishWith(tutor, admin, start, [asDocument(document.id)]);
    expect(await refusal(content(student, file))).toBe("NOT_FOUND");
    const { lineIds } = await giveCourse(server, person, start.id);
    expect(await (await content(student, file)).text()).toBe(pdf("one").toString());
    expect((await student.send("GET /files/[id]", undefined, { id: file })).status).toBe(200);
    expect(await refusal(content(student, file, "?download=1"))).toBe("ACTION_FORBIDDEN");

    const second = await changeDocument(tutor, document);
    const newFile = second.file!.id;
    expect(await refusal(content(student, newFile))).toBe("NOT_FOUND");
    const next = await publishWith(tutor, admin, live, [asDocument(document.id, 2, true)]);
    expect((await content(student, newFile, "?download=1")).status).toBe(200);
    // Withdrawn, but its students keep it.
    await act(admin, next, "withdraw", { note: "Made up" });
    expect((await content(student, newFile)).status).toBe(200);
    await takeCourse(server, lineIds[0]!);
    expect(await refusal(content(student, newFile))).toBe("NOT_FOUND");
    expect(await refusal(student.send("GET /files/[id]", undefined, { id: newFile }))).toBe("NOT_FOUND");
  });

  it("sees nothing of the materials in any public reply, and neither does the web app's login", async () => {
    const start = await course();
    const [document, video] = [await addDocument(tutor, start.id), await addVideo(tutor, start.id)];
    logLines.length = 0;
    const live = await publishWith(tutor, admin, start, [asDocument(document.id), asVideo(video)]);
    expect(lessonsOf(live)[0]!.materials).toHaveLength(2);
    const slug = live.content.slug!;
    const visitor = new Browser();
    const replies = [
      await visitor.send("GET /courses/[slug]", undefined, { parts: { slug }, query: "?locale=en" }),
      await visitor.send("GET /courses", undefined, { query: "?locale=en" }),
      await visitor.send("GET /courses/[slug]/related", undefined, { parts: { slug }, query: "?locale=en" }),
      await visitor.send("GET /search", undefined, { query: `?locale=en&q=${encodeURIComponent(live.content.title.en)}` }),
    ];
    expect(replies.map(({ status }) => status)).toEqual([200, 200, 200, 200]);
    const texts = [...(await Promise.all(replies.map((reply) => reply.text()))), logLines.join("\n")];
    const pool = new Pool({ connectionString: server.database.runtime.href, max: 1 });
    try {
      texts.push(JSON.stringify((await pool.query("select * from app.public_courses")).rows));
      for (const table of ["course_items", "item_versions", "videos", "video_captions", "course_materials", "course_version_videos", "sent_captions"]) {
        await expect(pool.query(`select * from app.${table}`)).rejects.toMatchObject({ code: "42501" });
      }
      for (const call of ["apply_video_report('simulated', 'a', 'ready', 1)", "learns_with(gen_random_uuid(), 1)", "file_access(gen_random_uuid())"]) {
        await expect(pool.query(`select app.${call}`)).rejects.toMatchObject({ code: "42501" });
      }
      // Nobody is signed in on this connection.
      for (const view of ["managed_items", "managed_item_versions", "managed_videos"]) expect((await pool.query(`select * from app.${view}`)).rows).toEqual([]);
    } finally {
      await pool.end();
    }
    expect(texts.at(-1)).toContain(slug);
    for (const text of texts) for (const secret of [document.id, video.id, document.file!.id, "materials\":"]) expect(text).not.toContain(secret);
  });
});
