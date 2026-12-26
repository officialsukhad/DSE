import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queue } from "../../src/server/jobs/queue";
import { signedByQueue } from "../support/simulated-queue";

const [current, next] = ["made-up-signing-key-1", "made-up-signing-key-2"];
const entrance = "https://dse.example/api/v1/jobs";
const settings = {
  APP_ENV: "preview",
  APP_ORIGIN: "https://dse.example",
  JOBS_DATABASE_URL: "postgres://dse_jobs:made-up@db.example/dse",
  QSTASH_TOKEN: "made-up-token",
  QSTASH_CURRENT_SIGNING_KEY: current,
  QSTASH_NEXT_SIGNING_KEY: next,
};
beforeEach(() => {
  for (const name of ["DATABASE_URL", "AUTH_DATABASE_URL", "PAYMENTS_DATABASE_URL", "SIMULATED_MESSAGES_DIR", "QSTASH_URL"]) vi.stubEnv(name, "");
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const body = Buffer.from("{}");
const check = (signature: string, sent = body) => queue()!.check(new Headers({ "Upstash-Signature": signature }), sent);

describe("the queue", () => {
  it("is not used without its settings", () => {
    vi.stubEnv("QSTASH_TOKEN", "");
    vi.stubEnv("QSTASH_CURRENT_SIGNING_KEY", "");
    vi.stubEnv("QSTASH_NEXT_SIGNING_KEY", "");
    expect(queue()).toBeNull();
  });

  it("believes a message signed with either of its keys", () => {
    for (const key of [current, next]) expect(() => check(signedByQueue(key, entrance, "{}"))).not.toThrow();
  });

  it("refuses everything else", () => {
    const now = Math.floor(Date.now() / 1000);
    const wrong = [
      "",
      "a.b.c",
      signedByQueue("another-signing-key", entrance, "{}"),
      signedByQueue(current, "https://other.example/api/v1/jobs", "{}"),
      signedByQueue(current, entrance, '{"changed":true}'),
      signedByQueue(current, entrance, "{}", { exp: now - 60 }),
      signedByQueue(current, entrance, "{}", { nbf: now + 60 }),
      signedByQueue(current, entrance, "{}", { iss: "Someone" }),
      signedByQueue(current, entrance, "{}", { exp: undefined }),
      unsigned(now),
    ];
    for (const signature of wrong) expect(() => check(signature), signature).toThrow("ACTION_FORBIDDEN");
    expect(() => check(signedByQueue(current, entrance, "{}"), Buffer.from("{ }"))).toThrow("ACTION_FORBIDDEN");
  });

  it("asks to be woken, and says nothing about anyone", async () => {
    const send = vi.fn<(address: string, options: RequestInit) => Promise<Response>>(() => Promise.resolve(new Response(null, { status: 201 })));
    vi.stubGlobal("fetch", send);
    await queue()!.wake(60);
    const [address, { headers, body: sent }] = send.mock.calls[0]!;
    expect(address).toBe(`https://qstash.upstash.io/v2/publish/${entrance}`);
    expect(headers).toMatchObject({ "Upstash-Delay": "60s", "Upstash-Retries": "3" });
    expect(sent).toBe("{}");
    send.mockResolvedValueOnce(new Response("made-up detail", { status: 429 }));
    await expect(queue()!.wake(0)).rejects.toThrow("The queue refused a message");
  });
});

/** A token that says it needs no signature. */
function unsigned(now: number): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = { iss: "Upstash", sub: entrance, nbf: now - 1, exp: now + 60, body: createHash("sha256").update("{}").digest("base64url") };
  const token = `${part({ alg: "none" })}.${part(claims)}`;
  return `${token}.${createHmac("sha256", "").update(token).digest("base64url")}`;
}
