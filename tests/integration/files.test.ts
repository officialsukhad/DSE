import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fileSchema, learningOptionsSchema, type FilePurpose } from "../../src/contracts/materials";
import { Browser, logLines, registerFully, restartWith, startServer, type TestServer } from "./browser";
import { pdf, png, sendBytes, sendFile, startFile } from "./file-records";
import { read, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

const email = "file-student@example.invalid";
let server: TestServer;
let student: Browser;
let other: Browser;
let tutor: Staff;
let support: Staff;
let person: string;

beforeAll(async () => {
  server = await startServer();
  [student, other] = [await registerFully(server, email), await registerFully(server, "file-other@example.invalid")];
  person = await idOf(server, email);
  tutor = await staffMember(server, "file-tutor@example.invalid", "tutor");
  support = await staffMember(server, "file-support@example.invalid", "support");
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await server.sql("delete from app.file_uses");
  await server.sql("delete from app.files");
  await server.sql("delete from identity.attempts");
  for (const part of ["incoming", "kept"]) rmSync(join(server.files, part), { recursive: true, force: true });
});

const complete = (browser: Browser, id: string) => browser.send("POST /files/[id]/complete", undefined, { id });
const content = (browser: Browser, id: string, options: { query?: string; headers?: Record<string, string> } = {}) =>
  browser.send("GET /files/[id]/content", undefined, { id, ...options });
const ask = (browser: Browser, purpose: FilePurpose, changes: object = {}) =>
  browser.send("POST /files", { purpose, name: "a.pdf", type: "application/pdf", bytes: 100, ...changes });
const everyPlace = () => readdirSync(server.files, { recursive: true, encoding: "utf8" }).filter((path) => /[0-9a-f]{8}-/.test(path));
const run = async () => (await import("../../src/server/jobs/run")).runJobs();

describe("sending a file", () => {
  it("makes it ready, and only its sender reads it", async () => {
    const bytes = pdf("the work of a made-up student");
    const file = await sendFile(student, { purpose: "studentWork", name: '作文 "1".pdf', bytes });
    expect(file).toMatchObject({ state: "ready", refusedBecause: null, name: '作文 "1".pdf', bytes: bytes.length });
    // The first copy is gone, and the kept one is not called after the file.
    expect(everyPlace()).toHaveLength(1);
    expect(everyPlace()[0]).not.toContain(file.id);

    const whole = await content(student, file.id);
    expect(Buffer.from(await whole.arrayBuffer())).toEqual(bytes);
    expect(Object.fromEntries(whole.headers)).toMatchObject({
      "content-type": "application/pdf", "x-content-type-options": "nosniff", "cache-control": "private, no-store", "accept-ranges": "bytes",
      "content-disposition": `inline; filename="__ _1_.pdf"; filename*=UTF-8''${encodeURIComponent('作文 "1".pdf')}`,
    });
    expect((await content(student, file.id, { query: "?download=1" })).headers.get("Content-Disposition")).toMatch(/^attachment/);

    for (const browser of [other, tutor.browser, support.browser]) {
      expect(await refusal(browser.send("GET /files/[id]", undefined, { id: file.id }))).toBe("NOT_FOUND");
      expect(await refusal(content(browser, file.id))).toBe("NOT_FOUND");
      expect(await refusal(complete(browser, file.id))).toBe("NOT_FOUND");
      expect(await refusal(sendBytes(browser, file.id, bytes))).toBe("NOT_FOUND");
    }
    expect(await refusal(content(new Browser(), file.id))).toBe("UNAUTHENTICATED");
  });

  it("gives parts of it", async () => {
    const bytes = pdf();
    const { id } = await sendFile(student, { purpose: "studentWork", bytes });
    const part = await content(student, id, { headers: { Range: "bytes=1-3" } });
    expect([part.status, part.headers.get("Content-Range"), part.headers.get("Content-Length"), await part.text()]).toEqual([
      206, `bytes 1-3/${bytes.length}`, "3", "PDF",
    ]);
    const beyond = await content(student, id, { headers: { Range: "bytes=9999-" } });
    expect([beyond.status, beyond.headers.get("Content-Range")]).toEqual([416, `bytes */${bytes.length}`]);
  });

  it("keeps no hidden details of a picture", async () => {
    // After the end of the picture, as phones do it.
    const bytes = Buffer.concat([png(), Buffer.from("22.302 N, 114.177 E")]);
    const file = await sendFile(student, { purpose: "studentWork", type: "image/png", bytes });
    expect(file).toMatchObject({ state: "ready", bytes: bytes.length });
    const opened = Buffer.from(await (await content(student, file.id)).arrayBuffer());
    expect(opened.equals(Buffer.concat([png(), Buffer.alloc(19)]))).toBe(true);
  });

  it("waits for the bytes, and gives the same file however often it is finished", async () => {
    const key = randomUUID();
    const first = await startFile(student, { purpose: "studentWork" }, key);
    const again = await startFile(student, { purpose: "studentWork" }, key);
    expect(again.file.id).toBe(first.file.id);
    expect(first.file.state).toBe("waiting");
    expect(await refusal(complete(student, first.file.id))).toBe("CONFLICT");
    expect(await refusal(content(student, first.file.id))).toBe("NOT_FOUND");
    await sendBytes(student, first.file.id, pdf());
    const replies = await Promise.all([1, 2, 3].map(() => complete(student, first.file.id)));
    for (const response of replies) expect(["checking", "ready"]).toContain(fileSchema.parse(await response.json()).state);
    expect(await read(fileSchema, student, "POST /files/[id]/complete", undefined, { id: first.file.id })).toMatchObject({ state: "ready" });
    expect(everyPlace()).toHaveLength(1);
    // Nobody changes a file that was checked.
    expect(await refusal(sendBytes(student, first.file.id, pdf("changed")))).toBe("CONFLICT");
  });

  it("gives the file to a request that another one overtook", async () => {
    const { file: { id } } = await startFile(student, { purpose: "studentWork" });
    await sendBytes(student, id, pdf());
    const storage = await import("../../src/server/files/storage");
    const real = storage.fileStorage()!;
    // The first request has read that the file waits. Before it looks for the bytes, a second one checks and moves them.
    vi.spyOn(storage, "fileStorage").mockReturnValueOnce({
      ...real,
      sizeOf: async (place) => {
        expect((await complete(student, id)).ok).toBe(true);
        return real.sizeOf(place);
      },
    });
    expect(await read(fileSchema, student, "POST /files/[id]/complete", undefined, { id })).toMatchObject({ state: "ready" });
  });

  it.each([
    ["a page that is called a picture", { purpose: "questionPicture", bytes: Buffer.from("<html><script>made up</script></html>") }, "wrongType"],
    ["a picture that is called a document", { purpose: "document", bytes: png() }, "wrongType"],
    ["a picture that broke off", { purpose: "questionPicture", bytes: png().subarray(0, 50) }, "unreadable"],
    ["a document that broke off", { purpose: "document", bytes: pdf().subarray(0, 12) }, "unreadable"],
    ["a table that is not text", { purpose: "questionImport", bytes: Buffer.from([0x50, 0x4b, 3, 4, 0, 0xff]) }, "wrongType"],
    ["the test text of a harmful file", { purpose: "document", bytes: pdf("X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*") }, "unsafe"],
  ] as const)("refuses %s, and keeps no copy", async (_, sent, because) => {
    const file = await sendFile(tutor.browser, sent);
    expect(file).toMatchObject({ state: "refused", refusedBecause: because });
    expect(everyPlace()).toEqual([]);
    expect(await refusal(content(tutor.browser, file.id))).toBe("NOT_FOUND");
  });

  it("refuses more bytes than were announced, and fewer", async () => {
    const long = await startFile(student, { purpose: "studentWork" });
    expect(await refusal(sendBytes(student, long.file.id, pdf("much longer than what was announced")))).toBe("PAYLOAD_TOO_LARGE");
    expect(everyPlace()).toEqual([]);
    await sendBytes(student, long.file.id, pdf("a"));
    expect(await read(fileSchema, student, "POST /files/[id]/complete", undefined, { id: long.file.id })).toMatchObject({ refusedBecause: "unreadable" });
  });

  it("waits again when the check could not be done", async () => {
    const { file } = await startFile(student, { purpose: "studentWork" });
    await sendBytes(student, file.id, pdf());
    const checker = await import("../../src/server/files/checker");
    vi.spyOn(checker, "fileChecker").mockReturnValueOnce({ isHarmful: () => Promise.reject(new Error("made up")) });
    const response = await complete(student, file.id);
    expect(await refusal(response)).toBe("PROVIDER_UNAVAILABLE");
    expect(await read(fileSchema, student, "GET /files/[id]", undefined, { id: file.id })).toMatchObject({ state: "waiting" });
    expect(await read(fileSchema, student, "POST /files/[id]/complete", undefined, { id: file.id })).toMatchObject({ state: "ready" });
  });

  it("takes over a check that was cut short", async () => {
    const { file } = await startFile(student, { purpose: "studentWork" });
    await sendBytes(student, file.id, pdf());
    await server.sql("update app.files set state = 'checking', place = gen_random_uuid(), checking_since = now() where id = $1", [file.id]);
    expect(await read(fileSchema, student, "POST /files/[id]/complete", undefined, { id: file.id })).toMatchObject({ state: "checking" });
    await server.sql("update app.files set checking_since = now() - interval '3 minutes' where id = $1", [file.id]);
    expect(await read(fileSchema, student, "POST /files/[id]/complete", undefined, { id: file.id })).toMatchObject({ state: "ready" });
  });
});

describe("who may send what", () => {
  it("follows the purpose", async () => {
    for (const purpose of ["document", "taskFile"] as const) {
      expect((await ask(tutor.browser, purpose)).status).toBe(201);
      expect(await refusal(ask(student, purpose))).toBe("ACTION_FORBIDDEN");
      expect(await refusal(ask(support.browser, purpose))).toBe("ACTION_FORBIDDEN");
    }
    expect(await refusal(ask(student, "questionImport", { type: "text/csv" }))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(ask(tutor.browser, "studentWork"))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(ask(student, "doubtPicture", { type: "image/png" }))).toBe("FEATURE_UNAVAILABLE");
    expect(await refusal(ask(new Browser(), "studentWork"))).toBe("UNAUTHENTICATED");
  });

  it("refuses a type and a size that the purpose does not allow", async () => {
    expect(await refusal(ask(student, "studentWork", { type: "text/html" }))).toBe("VALIDATION_FAILED, type INVALID_FORMAT");
    expect(await refusal(ask(student, "studentWork", { bytes: 10 * 1024 * 1024 + 1 }))).toBe("VALIDATION_FAILED, bytes INVALID_FORMAT");
  });

  it("has a limit for each person", async () => {
    const { limitUses } = await import("../../src/server/limits/attempts");
    const { filesSent } = await import("../../src/server/limits/limits");
    for (let count = 0; count < 300; count += 50) await Promise.all(Array.from({ length: 50 }, () => limitUses(filesSent(person), () => Promise.resolve())));
    expect(await refusal(ask(student, "studentWork"))).toBe("RATE_LIMITED");
    expect((await ask(other, "studentWork")).status).toBe(201);
  });
  it("takes nothing without a storage, and says so", async () => {
    restartWith({ LOCAL_FILES_DIR: "" });
    try {
      expect(await read(learningOptionsSchema, student, "GET /learning-options")).toEqual({ staffHelp: false, canUploadFiles: false, canUploadVideos: false });
      expect(await refusal(ask(student, "studentWork"))).toBe("FEATURE_UNAVAILABLE");
    } finally {
      restartWith({ LOCAL_FILES_DIR: server.files });
    }
    expect(await read(learningOptionsSchema, student, "GET /learning-options")).toMatchObject({ canUploadFiles: true });
  });
});

describe("removing files that nobody uses", () => {
  const age = (id: string, days: number) => server.sql("update app.files set unused_since = now() - $2 * interval '1 day' where id = $1 and unused_since is not null", [id, days]);
  const use = (id: string, owner: string, number = 1) =>
    server.sql("insert into app.file_uses (file_id, kind, owner_id, number) values ($1, 'work', $2, $3)", [id, owner, number]);
  const left = async () => (await server.sql<{ id: string }>("select id from app.files")).map(({ id }) => id);

  it("waits 7 days, and never touches one in use", async () => {
    const [young, old, used] = [await sendFile(student, { purpose: "studentWork" }), await sendFile(student, { purpose: "studentWork" }), await sendFile(student, { purpose: "studentWork" })];
    const { file: unsent } = await startFile(student, { purpose: "studentWork" });
    await sendBytes(student, unsent.id, pdf());
    const owner = randomUUID();
    await use(used.id, owner);
    await use(used.id, owner, 2);
    await Promise.all([age(young.id, 6.9), age(old.id, 7.1), age(used.id, 100), age(unsent.id, 8)]);
    await run();
    expect((await left()).sort()).toEqual([young.id, used.id].sort());
    expect(everyPlace()).toHaveLength(2);
    // It counts from the moment that the last use ends.
    await server.sql("delete from app.file_uses where number = 1");
    await age(used.id, 8);
    await run();
    expect(await left()).toContain(used.id);
    await server.sql("delete from app.file_uses");
    await run();
    expect(await left()).toContain(used.id);
    await age(used.id, 8);
    await run();
    expect(await left()).toEqual([young.id]);
  });

  it("comes back to one whose bytes could not be removed", async () => {
    const file = await sendFile(student, { purpose: "studentWork" });
    await age(file.id, 8);
    const storage = await import("../../src/server/files/storage");
    const real = storage.fileStorage()!;
    const broken = vi.spyOn(storage, "fileStorage").mockReturnValue({ ...real, remove: () => Promise.reject(new Error("made up")) });
    await run();
    broken.mockRestore();
    expect(logLines.join("\n")).toContain("files.removeFailed");
    expect(await refusal(content(student, file.id))).toBe("NOT_FOUND");
    await server.sql("update app.files set removing_at = now() - interval '2 hours'");
    await run();
    expect(await left()).toEqual([]);
    expect(everyPlace()).toEqual([]);
  });
});

describe("in the database", () => {
  it("the web app's login changes no file, and a checked one never changes", async () => {
    const file = await sendFile(student, { purpose: "studentWork" });
    const pool = new Pool({ connectionString: server.database.runtime.href, max: 1 });
    try {
      for (const text of ["select * from app.files", "delete from app.files", "update app.files set state = 'ready'", "select * from app.file_uses", "select app.take_unused_files('0', 1)", "select app.use_files('work', gen_random_uuid(), 0, '[]')", "select app.file_access(gen_random_uuid())"]) {
        await expect(pool.query(text)).rejects.toMatchObject({ code: "42501" });
      }
    } finally {
      await pool.end();
    }
    for (const change of ["place = gen_random_uuid()", "state = 'waiting'", "bytes = 1", "purpose = 'document'"]) {
      await expect(server.sql(`update app.files set ${change} where id = $1`, [file.id])).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("only its sender uses a ready file, for its purpose", async () => {
    const file = await sendFile(student, { purpose: "studentWork" });
    const { file: waiting } = await startFile(student, { purpose: "studentWork" });
    const [mine, theirs] = [await idOf(server, email), await idOf(server, "file-other@example.invalid")];
    const owner = randomUUID();
    const use = async (person: string, files: { id: string; purpose: string }[]) => {
      const [row] = await server.sql<{ refused: string[] }>(
        "with me as materialized (select set_config('app.person_id', $1, true)) select app.use_files('work', $2, 0, $3::jsonb) as refused from me",
        [person, owner, JSON.stringify(files)],
      );
      return row!.refused;
    };
    const right = { id: file.id, purpose: "studentWork" };
    expect(await use(theirs, [right])).toEqual([file.id]);
    expect(await use(mine, [right, { id: waiting.id, purpose: "studentWork" }])).toEqual([waiting.id]);
    expect(await use(mine, [{ ...right, purpose: "taskFile" }])).toEqual([file.id]);
    expect(await server.sql("select 1 from app.file_uses")).toEqual([]);
    expect(await use(mine, [right])).toEqual([]);
    expect(await server.sql("select unused_since from app.files where id = $1", [file.id])).toEqual([{ unused_since: null }]);
    expect(await use(mine, [])).toEqual([]);
    expect(await server.sql("select 1 from app.file_uses")).toEqual([]);
  });

  it("no log line holds a name or a place", async () => {
    logLines.length = 0;
    const file = await sendFile(student, { purpose: "studentWork", name: "made-up-secret-name.pdf" });
    const places = everyPlace().map((path) => path.split("/").at(-1)!);
    for (const word of ["made-up-secret-name", file.id, ...places]) expect(logLines.join("\n")).not.toContain(word);
    expect(existsSync(join(server.files, everyPlace()[0]!))).toBe(true);
  });
});
