import { savedAnswerSchema, type Answer, type Attempt, type SavedAnswer } from "../../contracts/assessment";
import { callApi, type Failure } from "../identity/api-client";
import { atSignOut } from "../identity/drafts";
import { viewerResource } from "../identity/resource";
import { sameSessionReturned, sessionHasEnded } from "../identity/session-return";
import { createStore } from "../identity/store";
import { holdTab } from "./before-closing";
import { cleanAnswer } from "./paper";
import { forgetUpload, isMoving, uploadOf, uploads } from "./uploads";

export type PartWork = {
  answer: Answer | null;
  isFlagged: boolean;
  /** The last one that the server gave. */
  revision: number;
  /** `waiting` is not on the server yet. The last two wait for the student. */
  state: "saved" | "waiting" | "conflict" | "unreadable";
  /** What the server has, when it is something else. */
  other: Pick<SavedAnswer, "answer" | "isFlagged" | "revision"> | null;
};
export type KeptAnswers = {
  parts: Readonly<Record<string, PartWork>>;
  /** The last try did not arrive. The page goes on trying. */
  isCutOff: boolean;
  /** `ended` takes no more answers. `gone` can no longer be opened. */
  end: "ended" | "gone" | null;
};

const waitMilliseconds = 700;
const triesAfter = [2, 4, 8, 15];

type Asked = { attemptId: string; partId: string };
export type Send = (asked: Asked & { body: { revision: number; answer: Answer | null; isFlagged: boolean; seconds: number } }) => Promise<{ ok: true; data: SavedAnswer } | { ok: false; failure: Failure }>;
/** The answer that the server has now. Null once nothing can be answered any more. */
type Look = (asked: Asked) => Promise<PartWork["other"] | null | Failure>;
type Wires = { send: Send; look: Look; sessionBack: () => Promise<boolean> };

const isSame = (a: Pick<PartWork, "answer" | "isFlagged">, b: Pick<PartWork, "answer" | "isFlagged">) =>
  a.isFlagged === b.isFlagged && JSON.stringify(cleanAnswer(a.answer)) === JSON.stringify(cleanAnswer(b.answer));

/**
 * Sends every change of one attempt to the server, one after another for each part, and keeps trying when the connection is lost.
 * It lives in the memory of this tab: through a change of language, another page and an ended session. Nothing is written to the
 * computer.
 */
export class AnswerKeeper {
  readonly store = createStore<KeptAnswers>({ parts: {}, isCutOff: false, end: null });
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly sending = new Set<string>();
  private readonly seconds = new Map<string, number>();
  /** Sent without a clear reply. The server may have any of them. */
  private readonly unclear = new Map<string, PartWork[]>();
  private failed = 0;
  /** The question that is open, so that a change of language comes back to it. */
  place = 0;
  readonly openedAt = (place: number) => void (this.place = place);
  private isStopped = false;

  constructor(
    private readonly attemptId: string,
    private readonly wires: Wires,
  ) {}

  /** What the server said when the page was read. An answer that is not saved yet stays. */
  take({ questions }: Pick<Attempt, "questions">) {
    const { parts } = this.store.get();
    const next: Record<string, PartWork> = {};
    for (const { part, answer, isFlagged, revision } of questions.flatMap((question) => question.parts)) {
      const mine = parts[part.id];
      const isNewer = mine?.state === "saved" && !this.sending.has(part.id) && revision >= mine.revision;
      next[part.id] = !mine || isNewer ? { answer, isFlagged, revision, state: "saved", other: null } : mine;
    }
    this.set({ parts: next });
  }

  change(partId: string, change: Partial<Pick<PartWork, "answer" | "isFlagged">>, isTyping = false) {
    const part = this.store.get().parts[partId];
    if (!part || this.store.get().end) return;
    // While both are shown, the student chooses before anything is sent.
    const state = part.state === "conflict" ? "conflict" : "waiting";
    this.put(partId, { ...change, state });
    if (state === "waiting") this.plan(partId, isTyping ? waitMilliseconds : 0);
  }

  /** A file that finished, whatever question is open by then. */
  addFile(partId: string, id: string) {
    const answer = this.store.get().parts[partId]?.answer;
    const { text, fileIds } = answer?.kind === "written" ? answer : { text: "", fileIds: [] };
    this.change(partId, { answer: { kind: "written", text, fileIds: [...fileIds, id] } });
  }

  spent(partId: string, seconds: number) {
    this.seconds.set(partId, (this.seconds.get(partId) ?? 0) + seconds);
  }

  /** After a conflict. Mine is then saved over the other one. */
  choose(partId: string, which: "mine" | "other") {
    const part = this.store.get().parts[partId];
    if (!part?.other) return;
    if (which === "other") return this.put(partId, { ...part.other, state: "saved", other: null });
    this.put(partId, { revision: part.other.revision, state: "waiting", other: null });
    this.plan(partId, 0);
  }

  /** Sends everything that waits at once, such as before the test is handed in or when the connection is back. */
  hurry = () => {
    for (const [partId, { state }] of Object.entries(this.store.get().parts)) if (state === "waiting") this.plan(partId, 0);
  };

  stop() {
    this.isStopped = true;
    for (const timer of this.timers.values()) clearTimeout(timer);
    holdTab(this, false);
  }

  private set(change: Partial<KeptAnswers>) {
    this.store.set({ ...this.store.get(), ...change });
    const { parts, end } = this.store.get();
    holdTab(this, !this.isStopped && end !== "gone" && Object.values(parts).some(({ state }) => state !== "saved"));
  }
  private put(partId: string, change: Partial<PartWork>) {
    const { parts } = this.store.get();
    this.set({ parts: { ...parts, [partId]: { ...parts[partId]!, ...change } } });
  }
  private plan(partId: string, wait: number) {
    clearTimeout(this.timers.get(partId));
    this.timers.set(partId, setTimeout(() => void this.save(partId), wait));
  }

  private async save(partId: string) {
    const part = this.store.get().parts[partId];
    // A newer change during a request is sent after it.
    if (!part || part.state !== "waiting" || this.sending.has(partId) || this.isStopped || this.store.get().end) return;
    this.sending.add(partId);
    const seconds = Math.min(Math.round(this.seconds.get(partId) ?? 0), 3600);
    this.seconds.delete(partId);
    const { answer, isFlagged, revision } = part;
    const result = await this.wires.send({ attemptId: this.attemptId, partId, body: { revision, answer: cleanAnswer(answer), isFlagged, seconds } });
    this.sending.delete(partId);
    if (this.isStopped) return;
    if (result.ok) {
      this.failed = 0;
      this.set({ isCutOff: false });
      return this.arrived(partId, part, result.data.revision);
    }
    this.spent(partId, seconds);
    await this.refused(partId, part, result.failure);
  }

  /** `sent` is on the server. What was typed meanwhile still has to go. */
  private arrived(partId: string, sent: PartWork, revision: number) {
    const now = this.store.get().parts[partId]!;
    this.unclear.delete(partId);
    const isDone = isSame(now, sent);
    this.put(partId, { revision, state: isDone ? "saved" : "waiting", other: null });
    if (!isDone) this.plan(partId, 0);
  }

  private async refused(partId: string, sent: PartWork, failure: Failure) {
    const { code } = failure;
    if (sessionHasEnded(failure)) {
      if (await this.wires.sessionBack()) return this.plan(partId, 0);
      return this.again(partId);
    }
    if (code === "CONFLICT") {
      const found = await this.wires.look({ attemptId: this.attemptId, partId });
      if (this.isStopped) return;
      if (found === null) return this.set({ end: "ended" });
      if ("code" in found) return this.again(partId);
      // The reply to an earlier try was lost, so the server has it already.
      if (isSame(found, sent)) return this.arrived(partId, sent, found.revision);
      if (this.unclear.get(partId)?.some((earlier) => isSame(found, earlier))) {
        this.unclear.delete(partId);
        this.put(partId, { revision: found.revision });
        return this.plan(partId, 0);
      }
      return this.put(partId, { state: "conflict", other: found });
    }
    if (code === "ACTION_FORBIDDEN") return this.set({ end: "ended" });
    if (code === "NOT_FOUND" || code === "FORBIDDEN") return this.set({ end: "gone" });
    if (code === "VALIDATION_FAILED" || code === "PAYLOAD_TOO_LARGE") {
      const now = this.store.get().parts[partId]!;
      if (isSame(now, sent)) return this.put(partId, { state: "unreadable" });
      return this.plan(partId, 0);
    }
    this.unclear.set(partId, [...(this.unclear.get(partId) ?? []), sent]);
    this.again(partId, "retryAfterSeconds" in failure ? (failure.retryAfterSeconds ?? 0) : 0);
  }

  private again(partId: string, atLeast = 0) {
    this.set({ isCutOff: true });
    const wait = triesAfter[Math.min(this.failed++, triesAfter.length - 1)]!;
    this.plan(partId, Math.max(wait, atLeast) * 1000);
  }
}

const sendToTest: Send = ({ attemptId, partId, body }) =>
  callApi({ method: "PUT", path: `/attempts/${encodeURIComponent(attemptId)}/answers/${encodeURIComponent(partId)}`, body, reply: savedAnswerSchema });

const wires = (look: Look, send: Send): Wires => ({
  look,
  send,
  async sessionBack() {
    await viewerResource.load();
    return sameSessionReturned();
  },
});

/** Names the upload of a file for one answer. */
export const answerUpload = (attemptId: string, partId: string) => `answer ${attemptId} ${partId}`;

const keepers = new Map<string, AnswerKeeper>();
/** How many answers of a test never reached the server. The result says so, for as long as the tab is open. */
export const lostAnswers = createStore<Readonly<Record<string, number>>>({});

/** Once the test is handed in. */
export function forgetAnswers(attemptId: string) {
  const keeper = keepers.get(attemptId);
  if (!keeper) return;
  let lost = 0;
  for (const [partId, { state }] of Object.entries(keeper.store.get().parts)) {
    const upload = uploadOf(uploads.get(), answerUpload(attemptId, partId));
    if (state !== "saved" || isMoving(upload?.[1]) || upload?.[1].step === "slow") lost++;
    if (upload) forgetUpload(upload[0]);
  }
  keeper.stop();
  keepers.delete(attemptId);
  if (lost > 0) lostAnswers.set({ ...lostAnswers.get(), [attemptId]: lost });
}
atSignOut(() => {
  for (const attemptId of [...keepers.keys()]) forgetAnswers(attemptId);
  lostAnswers.reset();
});

/** The same one for as long as the tab is open. The daily game sends its answers to another address. */
export function keeperOf(attemptId: string, look: Look, send: Send = sendToTest): AnswerKeeper {
  const keeper = keepers.get(attemptId) ?? new AnswerKeeper(attemptId, wires(look, send));
  keepers.set(attemptId, keeper);
  return keeper;
}
