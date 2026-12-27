import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { saveWorkRequestSchema, StudentTask } from "../../contracts/marking";
import type { z } from "zod";
import type { Failure } from "../identity/api-client";
import { DraftKeeper } from "./draft-keeper";

type Draft = StudentTask["draft"];
type Body = z.infer<typeof saveWorkRequestSchema>;
const empty: Draft = { revision: 0, plan: "", paragraphs: [], files: [], savedAt: null };

/** A server for one draft. `replies` says what goes wrong, in order. */
function made(...replies: ("lost" | Failure["code"])[]) {
  const server = { draft: empty as Draft | null };
  const bodies: Body[] = [];
  const refusal = (code: Failure["code"]) => ({ ok: false as const, failure: { code, fields: [] } as unknown as Failure });
  const send = vi.fn(async (body: Body) => {
    bodies.push(body);
    await Promise.resolve();
    const reply = replies.shift();
    if (reply && reply !== "lost") return refusal(reply);
    if (!server.draft) return refusal("NOT_FOUND");
    if (body.revision !== server.draft.revision) return refusal("CONFLICT");
    server.draft = { ...server.draft, plan: body.plan, paragraphs: body.paragraphs, revision: body.revision + 1 };
    if (reply === "lost") return refusal("LOST");
    return { ok: true as const, data: { revision: server.draft.revision, canSubmit: true } };
  });
  const keeper = new DraftKeeper(empty, { send, look: async () => server.draft, sessionBack: async () => true });
  return { server, bodies, keeper, kept: keeper.store.get };
}
const texts = (draft: Draft | null) => draft?.paragraphs.map(({ text }) => text);
const elsewhere = (text: string): Draft => ({ ...empty, revision: 5, paragraphs: [{ id: crypto.randomUUID(), text }] });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("the draft of a task", () => {
  it("is saved once the typing stops, and is saved only after the reply", async () => {
    const { keeper, bodies, kept } = made();
    keeper.change({ text: "One." }, true);
    await vi.advanceTimersByTimeAsync(1000);
    keeper.change({ text: "One.\n\nTwo. " }, true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(bodies).toHaveLength(0);
    expect(kept().state).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1000);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.paragraphs.map(({ text }) => text)).toEqual(["One.", "Two."]);
    expect(kept()).toMatchObject({ state: "saved", revision: 1, text: "One.\n\nTwo. " });
  });
  it("goes on trying after a lost connection, and is no conflict with itself after a lost reply", async () => {
    const { keeper, server, kept } = made("OFFLINE", "lost");
    keeper.change({ text: "One." });
    await vi.advanceTimersByTimeAsync(100);
    expect(kept()).toMatchObject({ isCutOff: true, state: "waiting" });
    await vi.advanceTimersByTimeAsync(2000);
    keeper.change({ text: "One and more." });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(texts(server.draft)).toEqual(["One and more."]);
    expect(kept()).toMatchObject({ isCutOff: false, state: "saved", revision: 2 });
  });
  it("waits for the student when another device saved something else", async () => {
    const { keeper, server, bodies, kept } = made();
    server.draft = elsewhere("Theirs.");
    keeper.change({ text: "Mine." });
    await vi.advanceTimersByTimeAsync(100);
    expect(kept()).toMatchObject({ state: "conflict", text: "Mine.", other: { text: "Theirs.", revision: 5 } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(bodies).toHaveLength(1);
    keeper.choose("mine");
    await vi.advanceTimersByTimeAsync(100);
    expect(texts(server.draft)).toEqual(["Mine."]);
    expect(kept()).toMatchObject({ state: "saved", other: null });
  });
  it("takes the other one when the student wants that", async () => {
    const { keeper, server, kept } = made();
    server.draft = elsewhere("Theirs.");
    keeper.change({ text: "Mine." });
    await vi.advanceTimersByTimeAsync(100);
    keeper.choose("other");
    expect(kept()).toMatchObject({ state: "saved", text: "Theirs.", revision: 5, other: null });
  });
  it("is not sent when it is too long, and is sent once it is shorter", async () => {
    const { keeper, bodies, kept } = made();
    keeper.change({ text: "a".repeat(10_001) });
    await vi.advanceTimersByTimeAsync(100);
    expect(kept().state).toBe("tooLong");
    expect(bodies).toHaveLength(0);
    keeper.change({ text: "a" });
    await vi.advanceTimersByTimeAsync(100);
    expect(kept().state).toBe("saved");
  });
  it("keeps what was typed when the task closes", async () => {
    const { keeper, server, kept } = made();
    server.draft = null;
    keeper.change({ text: "Mine." });
    await vi.advanceTimersByTimeAsync(100);
    expect(kept()).toMatchObject({ isGone: true, text: "Mine.", state: "waiting" });
  });
  it("is handed in only once everything has arrived", async () => {
    const { keeper } = made("OFFLINE");
    keeper.change({ text: "One." }, true);
    const first = keeper.settled();
    await vi.advanceTimersByTimeAsync(100);
    expect(await first).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await keeper.settled()).toBe(true);
  });
  it("follows the server only while nothing waits", async () => {
    const { keeper, kept } = made();
    keeper.take(elsewhere("Theirs."));
    expect(kept()).toMatchObject({ text: "Theirs.", revision: 5 });
    keeper.change({ plan: "Mine" }, true);
    keeper.take({ ...elsewhere("Newer."), revision: 6 });
    expect(kept().text).toBe("Theirs.");
  });
});
