import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { notificationsResponseSchema } from "../../src/contracts/commerce";
import { foldersResponseSchema, folderSchema, noteSchema, notesResponseSchema, type Note, type NotePlace } from "../../src/contracts/learning";
import type { ManagedDocument, ManagedVideo } from "../../src/contracts/materials";
import type { ManagedCourse } from "../../src/contracts/publishing";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import { addDocument, addVideo, changeDocument, giveCourse, lessonsOf, publishWith, startCourse, takeCourse } from "./learning-records";
import { act, managed, refreshProof, refusal, save, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let tutor: Staff;
let admin: Staff;
let student: Browser;
let person: string;
let other: Browser;
let course: ManagedCourse;
let video: ManagedVideo;
let document: ManagedDocument;
let line: string;
let lessonId: string;
const query = "?locale=en";

beforeAll(async () => {
  server = await startServer();
  tutor = await staffMember(server, "note-tutor@example.invalid", "tutor");
  admin = await staffMember(server, "note-admin@example.invalid", "admin");
  student = await registerFully(server, "note-student@example.invalid");
  person = await idOf(server, "note-student@example.invalid");
  other = await registerFully(server, "note-other@example.invalid");
  await refreshProof(server);
  const started = await startCourse(tutor, "notes");
  video = await addVideo(tutor, started.id);
  document = await addDocument(tutor, started.id);
  course = await publishWith(tutor, admin, started, [{ kind: "document", id: document.id, number: 1, canDownload: false }, { kind: "video", id: video.id }]);
  lessonId = lessonsOf(course)[0]!.id;
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await refreshProof(server);
  for (const table of ["notes", "note_folders", "document_reading"]) await server.sql(`delete from app.${table}`);
  await server.sql("select app.end_access(line_id) from app.course_access where withdrawn_at is null");
  line = (await giveCourse(server, person, course.id)).lineIds[0]!;
});

type Sent = Partial<Pick<Note, "id" | "kind" | "text" | "colour" | "folderId" | "place">>;
const inLesson = (atSeconds: number | null = 12): NotePlace => ({ kind: "lesson", courseId: course.id, lessonId, videoId: video.id, atSeconds });
const onPage = (page = 1, y = 0.5, number = 1): NotePlace =>
  ({ kind: "document", documentId: document.id, number, page, areas: [{ x: 0, y, width: 1, height: 0.1 }], quote: "words of the course" });
const send = (changes: Sent = {}, browser = student, key?: string) =>
  browser.send("POST /notes", { id: randomUUID(), kind: "note", text: "My words", colour: "yellow", folderId: null, place: { kind: "none" }, ...changes }, { query, key });
async function add(changes: Sent = {}): Promise<Note> {
  const response = await send(changes);
  expect(response.ok ? "" : await response.clone().text()).toBe("");
  return noteSchema.parse(await response.json());
}
const put = ({ id, version, kind, text, colour, folderId }: Note, changes: Partial<Note> = {}, browser = student) =>
  browser.send("PUT /notes/[id]", { version, kind, text, colour, folderId, ...changes }, { id, query });
const get = (id: string, browser = student) => browser.send("GET /notes/[id]", undefined, { id, query });
const list = async (more = "", browser = student) => notesResponseSchema.parse(await (await browser.send("GET /notes", undefined, { query: query + more })).json());
const folder = (id: string, name: string, browser = student) => browser.send("PUT /note-folders/[id]", { name }, { id });

describe("a note", () => {
  it("belongs to a lesson, a page or nothing, and is made once", async () => {
    const note = await add({ place: inLesson() });
    expect(note).toMatchObject({ version: 1, placeTitle: lessonsOf(course)[0]!.title.en, canOpenPlace: true, place: inLesson() });
    const { id, kind, text, colour, folderId, place } = note;
    expect(await add({ id, kind, text, colour, folderId, place })).toEqual(note);
    expect(await refusal(send({ id, text: "Other words" }))).toBe("CONFLICT");
    const changed = noteSchema.parse(await (await put(note, { text: "Better words" })).json());
    // The first request arrives once more. The change stays.
    expect(await add({ id, kind, text, colour, folderId, place })).toEqual(changed);
    expect(await add({ kind: "highlight", text: null, place: onPage() })).toMatchObject({ placeTitle: "Notes", place: onPage() });
    expect(await add({ kind: "bookmark", text: null })).toMatchObject({ placeTitle: null, canOpenPlace: false });
    expect(await refusal(send({ text: null }))).toBe("VALIDATION_FAILED, text INVALID_FORMAT");
    expect((await list()).items).toHaveLength(3);
  });

  it("is made once by two requests at the same moment", async () => {
    const id = randomUUID();
    expect((await Promise.all([1, 2, 3].map(() => send({ id })))).map(({ status }) => status)).toEqual([201, 201, 201]);
    expect((await list()).items).toHaveLength(1);
  });

  it("cannot be put where the student cannot go", async () => {
    for (const place of [
      { ...inLesson(), lessonId: randomUUID() }, { ...inLesson(), videoId: document.id }, { ...inLesson(), courseId: randomUUID() }, { ...onPage(), number: 2 },
      { ...onPage(), documentId: randomUUID() },
    ] as NotePlace[]) expect(await refusal(send({ place }))).toBe("NOT_FOUND");
    expect(await refusal(send({ place: onPage(4) }))).toBe("VALIDATION_FAILED, place.page INVALID_FORMAT");
    expect(await refusal(send({ place: onPage() }, other))).toBe("NOT_FOUND");
    expect(await refusal(send({}, tutor.browser))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(send({ folderId: randomUUID() }))).toBe("VALIDATION_FAILED, folderId INVALID_FORMAT");
  });

  it("changed on two devices keeps one and refuses the other", async () => {
    const note = await add();
    const both = await Promise.all([put(note, { text: "Phone" }), put(note, { text: "Laptop" })]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    const kept = noteSchema.parse(await (await get(note.id)).json());
    expect(kept.version).toBe(2);
    expect((await put(note, { text: kept.text })).status).toBe(200);
    expect(await refusal(put(note, { text: "My words" }))).toBe("CONFLICT");
  });

  it("is nobody else's", async () => {
    const note = await add();
    expect(await refusal(get(note.id, other))).toBe("NOT_FOUND");
    expect(await refusal(put(note, { text: "Taken" }, other))).toBe("NOT_FOUND");
    expect((await other.send("DELETE /notes/[id]", undefined, { id: note.id })).status).toBe(204);
    expect((await list("", other)).items).toEqual([]);
    // The same identifier says nothing about someone else's note.
    expect((await send({ id: note.id }, other)).status).toBe(201);
    for (let time = 0; time < 2; time += 1) expect((await student.send("DELETE /notes/[id]", undefined, { id: note.id })).status).toBe(204);
    expect(await refusal(get(note.id))).toBe("NOT_FOUND");
  });

  it("has a limit", async () => {
    await server.sql("insert into app.notes (person_id, id, kind, text, colour, place) select $1, gen_random_uuid(), 'note', 'a', 'pink', 'none' from generate_series(1, 4999)", [person]);
    const both = await Promise.all([send(), send()]);
    expect(both.map(({ status }) => status).sort()).toEqual([201, 403]);
    expect(await refusal(both.find(({ ok }) => !ok)!)).toBe("ACTION_FORBIDDEN");
  });

  it("keeps the student's words, and none of the course, after the access ends", async () => {
    const [there, here] = [await add({ place: onPage(), text: "On a page" }), await add({ place: inLesson() })];
    await takeCourse(server, line);
    const { items } = await list();
    expect(items).toMatchObject([
      { id: here.id, text: "My words", canOpenPlace: false }, { id: there.id, text: "On a page", canOpenPlace: false, placeTitle: "Notes", place: { quote: null } },
    ]);
    expect((await list("&q=words of the")).items).toEqual([]);
    expect((await put(there, { text: "Still mine" })).status).toBe(200);
    expect(await refusal(send({ place: onPage() }))).toBe("NOT_FOUND");
  });
});

describe("the list", () => {
  it("filters, searches and turns pages", async () => {
    const [late, early, first] = [await add({ place: onPage(2, 0.1) }), await add({ place: onPage(1, 0.9), kind: "highlight" }), await add({ place: onPage(1, 0.2), text: "100% sure_" })];
    const [after, before] = [await add({ place: inLesson(90) }), await add({ place: inLesson(5) })];
    const ids = async (more: string) => (await list(more)).items.map(({ id }) => id);
    expect(await ids("")).toEqual([before.id, after.id, first.id, early.id, late.id]);
    expect(await ids(`&documentId=${document.id}&number=1`)).toEqual([first.id, early.id, late.id]);
    expect(await ids(`&lessonId=${lessonId}`)).toEqual([before.id, after.id]);
    expect(await ids("&kind=highlight")).toEqual([early.id]);
    expect(await ids("&q=0%25%20SURE_")).toEqual([first.id]);
    expect(await ids("&q=of%20the%20course")).toEqual([first.id, early.id, late.id]);
    expect(await ids(`&courseId=${randomUUID()}`)).toEqual([]);
    const page = await list(`&documentId=${document.id}&limit=2`);
    expect(page.items.map(({ id }) => id)).toEqual([first.id, early.id]);
    expect(await ids(`&documentId=${document.id}&limit=2&cursor=${page.nextCursor}`)).toEqual([late.id]);
  });
});

describe("folders", () => {
  const folders = async () => foldersResponseSchema.parse(await (await student.send("GET /note-folders")).json()).items;

  it("are made, renamed and deleted, and their notes stay", async () => {
    const id = randomUUID();
    expect(folderSchema.parse(await (await folder(id, "Zebra")).json())).toEqual({ id, name: "Zebra", notes: 0 });
    await folder(randomUUID(), "algebra");
    const note = await add({ folderId: id });
    await folder(id, "Zoo");
    expect(await folders()).toMatchObject([{ name: "algebra", notes: 0 }, { id, name: "Zoo", notes: 1 }]);
    expect((await list(`&folderId=${id}`)).items).toHaveLength(1);
    expect((await other.send("DELETE /note-folders/[id]", undefined, { id })).status).toBe(204);
    expect(await folders()).toHaveLength(2);
    for (let time = 0; time < 2; time += 1) expect((await student.send("DELETE /note-folders/[id]", undefined, { id })).status).toBe(204);
    expect(noteSchema.parse(await (await get(note.id)).json()).folderId).toBeNull();
  });

  it("have a limit", async () => {
    await server.sql("insert into app.note_folders select $1, gen_random_uuid(), 'a' from generate_series(1, 99)", [person]);
    const last = randomUUID();
    expect((await folder(last, "Last")).status).toBe(200);
    expect(await refusal(folder(randomUUID(), "One more"))).toBe("ACTION_FORBIDDEN");
    expect((await folder(last, "Renamed")).status).toBe(200);
  });
});

describe("a newer version of a document", () => {
  const notices = async (browser = student) =>
    notificationsResponseSchema.parse(await (await browser.send("GET /notifications", undefined, { query })).json()).items.filter(({ notice }) => notice.kind === "documentUpdated");
  const run = async () => (await import("../../src/server/jobs/run")).runJobs();

  it("is told once to those who read the older one, when students can see it", async () => {
    const note = await add({ place: onPage() });
    const line = (await giveCourse(server, await idOf(server, "note-other@example.invalid"), course.id)).lineIds[0]!;
    document = await changeDocument(tutor, document);
    await run();
    expect(await notices()).toEqual([]);
    const now = await managed(tutor, course.id);
    const [lesson, ...rest] = now.content.modules[0]!.lessons;
    const materials = [{ kind: "document" as const, id: document.id, number: 2, canDownload: false }, { kind: "video" as const, id: video.id }];
    const content = { ...now.content, modules: [{ ...now.content.modules[0]!, lessons: [{ ...lesson!, materials }, ...rest] }, ...now.content.modules.slice(1)] };
    const approved = await act(admin, await act(tutor, await save(tutor, now, content), "submit"), "approve");
    // It opens in an hour. The server plans to wake then.
    course = await act(admin, approved, "publish", { publishAt: new Date(Date.now() + 3_600_000).toISOString() });
    await run();
    expect(await notices()).toEqual([]);
    const [{ seconds }] = await server.sql<{ seconds: number }>("select app.plan_wake('1 minute', '24 hours') as seconds") as [{ seconds: number }];
    expect(seconds).toBeGreaterThan(3000);
    expect(seconds).toBeLessThanOrEqual(3600);
    await server.sql("alter table app.course_versions disable trigger user");
    await server.sql("update app.course_versions set public_from = now() - interval '1 second' where public_from > now()");
    await server.sql("alter table app.course_versions enable trigger user");
    await Promise.all([run(), run()]);
    await run();
    expect((await notices()).map(({ notice }) => notice)).toEqual([{ kind: "documentUpdated", documentId: document.id, title: "Notes" }]);
    // They never opened the older one.
    expect(await notices(other)).toEqual([]);
    await takeCourse(server, line);
    // The old note stays with the old version, which still opens.
    expect(noteSchema.parse(await (await get(note.id)).json())).toMatchObject({ canOpenPlace: true, place: { number: 1, quote: "words of the course" } });
  });
});

describe("the web app's login", () => {
  it("reads no table, and nothing without a person", async () => {
    await add();
    const pool = new Pool({ connectionString: server.database.runtime.href, max: 1 });
    try {
      for (const table of ["notes", "note_folders"]) await expect(pool.query(`select * from app.${table}`)).rejects.toMatchObject({ code: "42501" });
      await expect(pool.query("select app.tell_readers()")).rejects.toMatchObject({ code: "42501" });
      for (const view of ["my_notes", "my_note_folders"]) expect((await pool.query(`select * from app.${view}`)).rows).toEqual([]);
    } finally {
      await pool.end();
    }
  });
});
