import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Answer, SavedAnswer } from "../../../src/contracts/assessment";
import { exampleAttempt, learningIds } from "../../support/learning-examples";
import type { Failure } from "../../../src/components/identity/api-client";
import { AnswerKeeper } from "../../../src/components/learning/answer-keeper";

const { numberPart } = learningIds;
const typed = (text: string): Answer => ({ kind: "number", typed: text });
type Body = { revision: number; answer: Answer | null; isFlagged: boolean; seconds: number };

/** A server for one part. `replies` says what goes wrong, in order. */
function made(...replies: ("lost" | Failure["code"])[]) {
  const server = { revision: 0, answer: null as Answer | null, isFlagged: false };
  const bodies: Body[] = [];
  const refusal = (code: Failure["code"]) => ({ ok: false as const, failure: { code, fields: [] } as unknown as Failure });
  const send = vi.fn(async ({ partId, body }: { partId: string; body: Body }) => {
    bodies.push(body);
    await Promise.resolve();
    const reply = replies.shift();
    if (reply && reply !== "lost") return refusal(reply);
    if (body.revision !== server.revision) return refusal("CONFLICT");
    Object.assign(server, { answer: body.answer, isFlagged: body.isFlagged, revision: server.revision + 1 });
    if (reply === "lost") return refusal("LOST");
    return { ok: true as const, data: { partId, ...server, savedAt: "2027-01-05T02:00:00.000Z" } satisfies SavedAnswer };
  });
  const keeper = new AnswerKeeper("attempt", { send, look: async () => ({ ...server }), sessionBack: async () => true });
  keeper.take(exampleAttempt);
  const part = () => keeper.store.get().parts[numberPart]!;
  return { server, bodies, keeper, part };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("the answers of an attempt", () => {
  it("are sent once the typing stops, and are saved only after the reply", async () => {
    const { keeper, bodies, part } = made();
    keeper.change(numberPart, { answer: typed("1") }, true);
    keeper.spent(numberPart, 4.4);
    keeper.change(numberPart, { answer: typed("12 ") }, true);
    expect(part().state).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1000);
    expect(bodies).toEqual([{ revision: 0, answer: typed("12"), isFlagged: false, seconds: 4 }]);
    expect(part()).toMatchObject({ state: "saved", revision: 1, answer: typed("12 ") });
  });
  it("go on trying after a lost connection, with the same content", async () => {
    const { keeper, bodies, part } = made("OFFLINE", "INTERNAL");
    keeper.change(numberPart, { answer: typed("12") });
    await vi.advanceTimersByTimeAsync(100);
    expect(keeper.store.get().isCutOff).toBe(true);
    expect(part().state).toBe("waiting");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(bodies).toHaveLength(3);
    expect(keeper.store.get().isCutOff).toBe(false);
    expect(part().state).toBe("saved");
  });
  it("are no conflict with themselves when only the reply was lost", async () => {
    const { keeper, server, part } = made("lost");
    keeper.change(numberPart, { answer: typed("12") });
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.revision).toBe(1);
    expect(part()).toMatchObject({ state: "saved", revision: 1 });
  });
  it("are no conflict either when more was typed after the lost reply", async () => {
    const { keeper, server, part } = made("lost");
    keeper.change(numberPart, { answer: typed("1") });
    await vi.advanceTimersByTimeAsync(100);
    keeper.change(numberPart, { answer: typed("12") });
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.answer).toEqual(typed("12"));
    expect(part()).toMatchObject({ state: "saved", revision: 2 });
  });
  it("show both after a change in another tab, and send the chosen one", async () => {
    const { keeper, server, part } = made();
    Object.assign(server, { revision: 3, answer: typed("9") });
    keeper.change(numberPart, { answer: typed("12") });
    await vi.advanceTimersByTimeAsync(100);
    expect(part()).toMatchObject({ state: "conflict", answer: typed("12"), other: { answer: typed("9") } });
    // Nothing more is sent before the choice.
    keeper.change(numberPart, { answer: typed("13") });
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.answer).toEqual(typed("9"));
    keeper.choose(numberPart, "mine");
    await vi.advanceTimersByTimeAsync(100);
    expect(server.answer).toEqual(typed("13"));
    expect(part()).toMatchObject({ state: "saved", revision: 4, other: null });
  });
  it("can take the other one", async () => {
    const { keeper, server, part } = made();
    Object.assign(server, { revision: 3, answer: typed("9") });
    keeper.change(numberPart, { answer: typed("12") });
    await vi.advanceTimersByTimeAsync(100);
    keeper.choose(numberPart, "other");
    expect(part()).toMatchObject({ state: "saved", answer: typed("9"), revision: 3 });
  });
  it("send what was typed during a request after it", async () => {
    const { keeper, bodies, part } = made();
    keeper.change(numberPart, { answer: typed("1") });
    vi.advanceTimersByTime(0);
    keeper.change(numberPart, { answer: typed("12") });
    await vi.advanceTimersByTimeAsync(100);
    expect(bodies.map(({ revision, answer }) => [revision, answer])).toEqual([[0, typed("1")], [1, typed("12")]]);
    expect(part().state).toBe("saved");
  });
  it("wait for another try when the server cannot read a number", async () => {
    const { keeper, part } = made("VALIDATION_FAILED");
    keeper.change(numberPart, { answer: typed("twelve") });
    await vi.advanceTimersByTimeAsync(5000);
    expect(part().state).toBe("unreadable");
    keeper.change(numberPart, { answer: typed("12") });
    await vi.advanceTimersByTimeAsync(100);
    expect(part().state).toBe("saved");
  });
  it("stop at the end of the test", async () => {
    const { keeper, bodies } = made("ACTION_FORBIDDEN");
    keeper.change(numberPart, { answer: typed("12") });
    await vi.advanceTimersByTimeAsync(100);
    expect(keeper.store.get().end).toBe("ended");
    keeper.change(numberPart, { answer: typed("13") });
    await vi.advanceTimersByTimeAsync(5000);
    expect(bodies).toHaveLength(1);
  });
  it("stay when the page is read again, and give way once they are saved", async () => {
    const { keeper, part } = made("OFFLINE");
    keeper.change(numberPart, { answer: typed("12") });
    await vi.advanceTimersByTimeAsync(100);
    keeper.take(exampleAttempt);
    expect(part().answer).toEqual(typed("12"));
    await vi.advanceTimersByTimeAsync(5000);
    const [question] = exampleAttempt.questions;
    const parts = question!.parts.map((other) => ({ ...other, answer: typed("7"), revision: 2 }));
    keeper.take({ questions: [{ ...question!, parts }] });
    expect(part()).toMatchObject({ answer: typed("7"), revision: 2 });
  });
});
