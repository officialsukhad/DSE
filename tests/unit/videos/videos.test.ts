import { createHash, createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { playerSchema, uploadSchema } from "../../../src/contracts/materials";
import { bunnyStream } from "../../../src/server/videos/bunny";
import { videoCompany } from "../../../src/server/videos/company";
import { simulatedVideos } from "../../../src/server/videos/simulated";
import { readVtt, toVtt } from "../../../src/server/videos/vtt";

const reference = "00000000-0000-4000-8000-000000000001";
const videoId = "00000000-0000-4000-8000-000000000002";
const settings = { libraryId: "759", apiKey: "made-up-api-key-made-up", readKey: "made-up-read-key-made-up", tokenKey: "made-up-token-key-made-up" };
const company = bunnyStream(settings);
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("in production", () => {
  it("the made-up company refuses to run, and only the real one is used", () => {
    for (const name of ["PAYMENTS_DATABASE_URL", "JOBS_DATABASE_URL", "SIMULATED_MESSAGES_DIR", "LOCAL_FILES_DIR"]) vi.stubEnv(name, "");
    for (const [name, value] of Object.entries({
      APP_ENV: "production", APP_ORIGIN: "https://made-up.example.invalid", AUTH_SECRET: "x".repeat(32), SECOND_STEP_SECRET: "x".repeat(32), VISITOR_ADDRESS_HEADER: "Visitor-Address",
      DATABASE_URL: "postgres://dse_request:made-up@db.example.invalid/dse", AUTH_DATABASE_URL: "postgres://dse_auth:made-up@db.example.invalid/dse",
    })) vi.stubEnv(name, value);
    expect(videoCompany()).toBeNull();
    expect(() => simulatedVideos()).toThrow("never runs");
    vi.stubEnv("BUNNY_LIBRARY_ID", "759");
    expect(() => videoCompany()).toThrow("BUNNY_API_KEY is missing");
    for (const name of ["BUNNY_API_KEY", "BUNNY_READ_KEY", "BUNNY_TOKEN_KEY"]) vi.stubEnv(name, "made-up-key-made-up-key");
    expect(videoCompany()?.name).toBe("bunny");
  });
});

describe("the requests to Bunny Stream, as its documentation says", () => {
  function answer(...replies: [number, unknown?][]) {
    const sent: { url: string; method: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      sent.push({ url, method: init.method!, body: init.body ? JSON.parse(init.body as string) : undefined });
      expect(new Headers(init.headers).get("AccessKey")).toBe(settings.apiKey);
      const [status, body] = replies.shift()!;
      return Promise.resolve(Response.json(body ?? {}, { status }));
    });
    return sent;
  }

  it("makes a video under our own identifier", async () => {
    const sent = answer([200, { guid: reference, more: 1 }]);
    expect(await company.create(videoId)).toBe(reference);
    expect(sent).toEqual([{ url: "https://video.bunnycdn.com/library/759/videos", method: "POST", body: { title: videoId } }]);
  });

  it.each([
    [{ status: 0, length: 0 }, { state: "waiting", seconds: null }],
    [{ status: 1, length: 0 }, { state: "processing", seconds: null }],
    [{ status: 3, length: 12 }, { state: "processing", seconds: null }],
    [{ status: 4, length: 12 }, { state: "ready", seconds: 12 }],
    [{ status: 4, length: 0 }, { state: "processing", seconds: null }],
    [{ status: 5, length: 0 }, { state: "failed", seconds: null }],
    [{ status: 6, length: 0 }, { state: "failed", seconds: null }],
    [{ status: 8, length: 12 }, { state: "processing", seconds: null }],
  ])("reads %j", async (found, report) => {
    answer([200, found]);
    expect(await company.find(reference)).toEqual(report);
  });

  it("says when a video is unknown, and throws for any other refusal", async () => {
    answer([404], [500], [401]);
    expect(await company.find(reference)).toBeNull();
    await expect(company.find(reference)).rejects.toThrow();
    await expect(company.create(videoId)).rejects.toThrow();
  });

  it("signs an upload, and no key is in it", () => {
    const upload = uploadSchema.parse(company.uploadTo({ videoId, reference, type: "video/mp4" }));
    const { AuthorizationExpire: expires, AuthorizationSignature } = upload.headers;
    expect(AuthorizationSignature).toBe(sha256(`759${settings.apiKey}${expires}${reference}`));
    expect(Math.abs(Number(expires) * 1000 - Date.parse(upload.expiresAt))).toBeLessThan(1000);
    expect(JSON.stringify(upload)).not.toContain(settings.apiKey);
  });

  it("signs the address of a player", () => {
    const player = playerSchema.parse(company.player(reference, new Date(1_800_000_000_000)));
    expect(player).toEqual({
      kind: "bunny",
      embedUrl: `https://player.mediadelivery.net/embed/759/${reference}?token=${sha256(`${settings.tokenKey}${reference}1800000000`)}&expires=1800000000`,
    });
  });

  it("replaces and removes captions", async () => {
    const sent = answer([404], [200], [200]);
    await company.setCaptions(reference, "zh-HK", [{ from: 0, to: 1.5, text: "一 < 二" }]);
    await company.setCaptions(reference, "zh-HK", null);
    expect(sent.map(({ method }) => method)).toEqual(["DELETE", "POST", "DELETE"]);
    expect(sent[1]!.url).toBe(`https://video.bunnycdn.com/library/759/videos/${reference}/captions/zh-HK`);
    const { captionsFile } = sent[1]!.body as { captionsFile: string };
    expect(Buffer.from(captionsFile, "base64").toString()).toBe("WEBVTT\n\n00:00:00.000 --> 00:00:01.500\n一 &lt; 二\n");
  });

  it("believes only a message that is signed over its exact bytes, and that is about our library", () => {
    const body = JSON.stringify({ VideoLibraryId: 759, VideoGuid: reference, Status: 3 });
    const headers = (key: string, text = body, version = "v1") => new Headers({
      "X-BunnyStream-Signature": createHmac("sha256", key).update(text).digest("hex"),
      "X-BunnyStream-Signature-Version": version,
      "X-BunnyStream-Signature-Algorithm": "hmac-sha256",
    });
    expect(company.readMessage(headers(settings.readKey), Buffer.from(body))).toBe(reference);
    const other = body.replace("759", "760");
    expect(company.readMessage(headers(settings.readKey, other), Buffer.from(other))).toBeNull();
    for (const [sent, text] of [[headers("another-key"), body], [headers(settings.readKey), `${body} `], [headers(settings.readKey, body, "v2"), body], [new Headers(), body]] as const) {
      expect(() => company.readMessage(sent, Buffer.from(text))).toThrow(expect.objectContaining({ code: "ACTION_FORBIDDEN" }));
    }
  });
});

describe("captions", () => {
  it("reads names, styles, notes, entities and hours", () => {
    const file = "\uFEFFWEBVTT - made up\r\n\r\nNOTE a note\r\n\r\nSTYLE\r\n::cue { color: red }\r\n\r\nfirst\r\n00:01.000 --> 00:02.500 align:start\r\n<v Tutor>Let <i>x</i> &lt; 3</v>\r\nsecond line\r\n\r\n01:00:00.000 --> 01:00:01.000\r\n一加一\r\n";
    expect(readVtt(file)).toEqual([
      { from: 1, to: 2.5, text: "Let x < 3\nsecond line" },
      { from: 3600, to: 3601, text: "一加一" },
    ]);
  });

  it.each([
    ["no header", "00:01.000 --> 00:02.000\na"],
    ["another word", "WEBVTTX\n\n00:01.000 --> 00:02.000\na"],
    ["an end before its start", "WEBVTT\n\n00:02.000 --> 00:01.000\na"],
    ["times that go backwards", "WEBVTT\n\n00:05.000 --> 00:06.000\na\n\n00:01.000 --> 00:02.000\nb"],
    ["a time that is not one", "WEBVTT\n\n00:01 --> 00:02\na"],
    ["nothing said", "WEBVTT\n\n00:01.000 --> 00:02.000\n<i></i>"],
    ["no cues", "WEBVTT\n"],
  ])("refuses %s", (_, file) => expect(readVtt(file)).toBeNull());

  it("writes what it reads", () => {
    const cues = [{ from: 0, to: 0.001, text: "a & b" }, { from: 3661.25, to: 3662, text: "<script>\nc" }];
    expect(readVtt(toVtt(cues))).toEqual(cues);
  });
});
