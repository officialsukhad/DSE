import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { fileChecker, simulatedChecker } from "../../../src/server/files/checker";
import { rangeOf } from "../../../src/server/files/files";
import { localStorage } from "../../../src/server/files/local-storage";
import { s3Storage, signedAddress } from "../../../src/server/files/s3-storage";
import { fileStorage, readAll, type FileStorage } from "../../../src/server/files/storage";

const settings = ["DATABASE_URL", "AUTH_DATABASE_URL", "PAYMENTS_DATABASE_URL", "JOBS_DATABASE_URL", "SIMULATED_MESSAGES_DIR", "LOCAL_FILES_DIR"];
function runAs(environment: string, more: Record<string, string> = {}) {
  for (const name of settings) vi.stubEnv(name, "");
  const isLocal = environment === "test";
  vi.stubEnv("APP_ENV", environment);
  vi.stubEnv("APP_ORIGIN", isLocal ? "http://localhost:3000" : "https://made-up.example.invalid");
  if (!isLocal) {
    vi.stubEnv("DATABASE_URL", "postgres://dse_request:made-up@db.example.invalid/dse");
    vi.stubEnv("AUTH_DATABASE_URL", "postgres://dse_auth:made-up@db.example.invalid/dse");
    for (const name of ["AUTH_SECRET", "SECOND_STEP_SECRET"]) vi.stubEnv(name, "made-up-secret-made-up-secret-made-up");
    vi.stubEnv("VISITOR_ADDRESS_HEADER", "Visitor-Address");
  }
  for (const [name, value] of Object.entries(more)) vi.stubEnv(name, value);
}
afterEach(() => vi.unstubAllEnvs());

const bucket = { FILES_ENDPOINT: "https://storage.example.invalid", FILES_BUCKET: "made-up", FILES_REGION: "made-up-1", FILES_KEY_ID: "made-up-key", FILES_SECRET: "made-up-secret-key" };

describe("in production", () => {
  it("the folder and the made-up checker refuse to run", () => {
    runAs("production");
    expect(() => localStorage("files", "https://made-up.example.invalid")).toThrow("never runs");
    expect(() => simulatedChecker()).toThrow("never runs");
    expect(fileChecker()).toBeNull();
    expect(fileStorage()).toBeNull();
  });
  it("a setting for the folder stops the server", () => {
    runAs("production", { LOCAL_FILES_DIR: "files" });
    expect(() => fileStorage()).toThrow("LOCAL_FILES_DIR");
  });
  it("the real storage works without the folder, and half of its settings stop the server", () => {
    runAs("production", bucket);
    expect(fileStorage()).not.toBeNull();
    vi.stubEnv("FILES_BUCKET", "");
    expect(() => fileStorage()).toThrow("FILES_BUCKET is missing");
  });
});

it("signs an address as Amazon's own example does", () => {
  // From "Authenticating Requests: Using Query Parameters" in Amazon's S3 documentation, with its published made-up key.
  const address = signedAddress({
    method: "GET", url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"), headers: {}, now: new Date("2013-05-24T00:00:00Z"),
    region: "us-east-1", keyId: "AKIAIOSFODNN7EXAMPLE", secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", seconds: 86400,
  });
  expect(new URL(address).searchParams.get("X-Amz-Signature")).toBe("aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
});

/** Answers as the storage does, and keeps objects in memory. It does not check signatures. */
const objects = new Map<string, Buffer>();
let fake: Server;
let folder: string;
beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dse-storage-"));
  fake = createServer((request, response) => {
    const path = new URL(request.url!, "http://localhost").pathname;
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk)).on("end", () => {
      const found = objects.get(path);
      const source = request.headers["x-amz-copy-source"] as string | undefined;
      if (request.method === "PUT" && source) {
        const copied = objects.get(source);
        if (copied) objects.set(path, copied);
        // The storage can say 200 before it fails.
        response.end(copied ? "<CopyObjectResult></CopyObjectResult>" : "<Error></Error>");
      } else if (request.method === "PUT") {
        objects.set(path, Buffer.concat(chunks));
        response.end();
      } else if (request.method === "DELETE") {
        objects.delete(path);
        response.writeHead(204).end();
      } else if (!found) {
        response.writeHead(404).end();
      } else {
        const [, from, to] = /bytes=(\d+)-(\d+)/.exec(request.headers.range ?? "") ?? [];
        const part = from ? found.subarray(Number(from), Number(to) + 1) : found;
        response.writeHead(from ? 206 : 200, { "Content-Length": part.length }).end(request.method === "HEAD" ? undefined : part);
      }
    });
  });
  await new Promise<void>((ready) => fake.listen(0, "127.0.0.1", ready));
});
afterAll(() => {
  fake.close();
  rmSync(folder, { recursive: true, force: true });
});

const id = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const kinds: [string, () => FileStorage][] = [
  ["the folder", () => localStorage(folder, "http://localhost:3000")],
  ["the shape of S3", () => s3Storage({ endpoint: `http://127.0.0.1:${(fake.address() as AddressInfo).port}`, bucket: "made-up", region: "made-up-1", keyId: "made-up", secret: "made-up" })],
];
describe.each(kinds)("%s", (name, create) => {
  it("keeps, copies, reads and removes", async () => {
    runAs("test");
    const storage = create();
    expect(await storage.sizeOf(`incoming/${id}`)).toBeNull();
    await expect(storage.copy(`incoming/${id}`, `kept/${other}`)).rejects.toThrow();
    await expect(storage.read(`incoming/${id}`)).rejects.toThrow();

    const upload = storage.uploadTo(`incoming/${id}`, { type: "text/csv", bytes: 10 });
    expect(upload.headers).toEqual({ "Content-Type": "text/csv" });
    if (name === "the folder") {
      expect(upload.url).toBe(`http://localhost:3000/api/v1/files/${id}/bytes`);
      vi.stubEnv("LOCAL_FILES_DIR", folder);
      const { receiveLocally } = await import("../../../src/server/files/local-storage");
      await expect(receiveLocally(`incoming/${id}`, new Response("01234567890").body, 10)).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
      expect(await storage.sizeOf(`incoming/${id}`)).toBeNull();
      await receiveLocally(`incoming/${id}`, new Response("0123456789").body, 10);
    } else {
      expect(new URL(upload.url).searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
      expect((await fetch(upload.url, { method: "PUT", headers: upload.headers, body: "0123456789" })).ok).toBe(true);
    }

    await storage.copy(`incoming/${id}`, `kept/${other}`);
    await storage.remove(`incoming/${id}`);
    await storage.remove(`incoming/${id}`);
    expect(await storage.sizeOf(`incoming/${id}`)).toBeNull();
    expect(await storage.sizeOf(`kept/${other}`)).toBe(10);
    expect((await readAll(await storage.read(`kept/${other}`))).toString()).toBe("0123456789");
    expect((await readAll(await storage.read(`kept/${other}`, { from: 2, to: 4 }))).toString()).toBe("234");
    await storage.write(`kept/${other}`, new Uint8Array(Buffer.from("written")), "image/png");
    expect((await readAll(await storage.read(`kept/${other}`))).toString()).toBe("written");
  });
});

it("the folder refuses a place outside itself", async () => {
  runAs("test");
  const storage = localStorage(folder, "http://localhost:3000");
  await expect(async () => storage.sizeOf("kept/../../etc/passwd")).rejects.toThrow("Not a place");
});

it("the made-up checker finds the test text also between two chunks", async () => {
  runAs("test");
  const text = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
  const stream = (...parts: string[]) => Readable.toWeb(Readable.from(parts.map((part) => Buffer.from(part)))) as ReadableStream<Uint8Array>;
  expect(await simulatedChecker().isHarmful(stream("%PDF-", text.slice(0, 30), text.slice(30), "end"))).toBe(true);
  expect(await simulatedChecker().isHarmful(stream("%PDF-", text.slice(0, 30), "and", text.slice(30)))).toBe(false);
});

it.each([
  [null, null], ["bytes=0-3", { from: 0, to: 3 }], ["bytes=4-", { from: 4, to: 9 }], ["bytes=-3", { from: 7, to: 9 }], ["bytes=-30", { from: 0, to: 9 }],
  ["bytes=8-99", { from: 8, to: 9 }], ["bytes=10-", "unsatisfiable"], ["bytes=-0", "unsatisfiable"], ["bytes=3-2", null], ["bytes=0-1,3-4", null], ["bytes=-", null], ["lines=1-2", null],
])("reads the range %s of ten bytes", (header, expected) => {
  expect(rangeOf(header, 10)).toEqual(expected);
});
