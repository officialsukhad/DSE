import type { z } from "zod";
import { savedWorkSchema, saveWorkRequestSchema, studentTaskSchema, type paragraphSchema, type StudentTask } from "../../contracts/marking";
import type { Locale } from "../../i18n/locales";
import { withQuery } from "../catalogue/public-read";
import { callApi, type Failure } from "../identity/api-client";
import { atSignOut } from "../identity/drafts";
import { viewerResource } from "../identity/resource";
import { sameSessionReturned, sessionHasEnded } from "../identity/session-return";
import { createStore } from "../identity/store";
import { holdTab } from "./before-closing";
import { cleanWords } from "./words";
import { paragraphsOf, textOf } from "./writing";

export type Paragraph = z.infer<typeof paragraphSchema>;
/** What the student writes, as it stands in the fields. */
export type Writing = { text: string; plan: string; fileIds: readonly string[] };
export type KeptDraft = Writing & {
  paragraphs: readonly Paragraph[];
  /** The last one that the server gave. */
  revision: number;
  /** Whether that one can be handed in, from the reply to its save. Null when it came another way. */
  canSubmit: boolean | null;
  /** `waiting` is not on the server yet. The last three wait for the student. */
  state: "saved" | "waiting" | "conflict" | "tooLong" | "refused";
  /** What the server has, when it is something else. */
  other: (Writing & { paragraphs: readonly Paragraph[]; revision: number }) | null;
  /** The last try did not arrive. The page goes on trying. */
  isCutOff: boolean;
  /** The task can no longer be opened. */
  isGone: boolean;
};
type ServerDraft = StudentTask["draft"];
type Body = z.infer<typeof saveWorkRequestSchema>;
type Wires = {
  send: (body: Body) => Promise<{ ok: true; data: { revision: number; canSubmit: boolean } } | { ok: false; failure: Failure }>;
  /** The draft that the server has now. Null once the task is closed. */
  look: () => Promise<ServerDraft | null | Failure>;
  sessionBack: () => Promise<boolean>;
};

const waitMilliseconds = 1500;
const triesAfter = [2, 4, 8, 15];

const writingOf = ({ paragraphs, plan, files, revision }: ServerDraft) => ({ text: textOf(paragraphs), plan, fileIds: files.map(({ id }) => id), paragraphs, revision, canSubmit: null });
type Comparable = Pick<KeptDraft, "paragraphs" | "plan" | "fileIds">;
/** What a version is made of. The plan does not count. */
export const isSameWork = (a: Omit<Comparable, "plan">, b: Omit<Comparable, "plan">) => textOf(a.paragraphs) === textOf(b.paragraphs) && a.fileIds.join() === b.fileIds.join();
const isSame = (a: Comparable, b: Comparable) => isSameWork(a, b) && cleanWords(a.plan) === cleanWords(b.plan);

/**
 * Saves the draft of one task by itself, one request after another, and keeps trying when the connection is lost.
 * It lives in the memory of this tab: through a change of language, another page and an ended session. Nothing is written to the
 * computer.
 */
export class DraftKeeper {
  readonly store;
  /** The practice timer. `endsAt` is null while it stands still. */
  readonly timer = createStore<{ endsAt: string | null; left: number | null }>({ endsAt: null, left: null });
  private planned: ReturnType<typeof setTimeout> | undefined;
  private isSending = false;
  private isStopped = false;
  private failed = 0;
  /** Sent without a clear reply. The server may have any of them. */
  private unclear: Comparable[] = [];

  constructor(
    draft: ServerDraft,
    private readonly wires: Wires,
  ) {
    this.store = createStore<KeptDraft>({ ...writingOf(draft), state: "saved", other: null, isCutOff: false, isGone: false });
  }

  /** What the server said when the page was read. Something that is not saved yet stays. */
  take(draft: ServerDraft) {
    const { state, revision } = this.store.get();
    if (state === "saved" && !this.isSending && draft.revision > revision) this.put(writingOf(draft));
  }

  change(change: Partial<Writing>, isTyping = false) {
    const now = this.store.get();
    if (now.isGone) return;
    // While both are shown, the student chooses before anything is sent.
    const state = now.state === "conflict" ? "conflict" : "waiting";
    this.put({ ...change, ...(change.text !== undefined && { paragraphs: paragraphsOf(change.text, now.paragraphs) }), state });
    if (state === "waiting") this.plan(isTyping ? waitMilliseconds : 0);
  }

  /** A file that finished, whatever page is open by then. */
  readonly addFile = (id: string) => this.change({ fileIds: [...this.store.get().fileIds, id] });

  /** After a conflict. Mine is then saved over the other one. */
  choose(which: "mine" | "other") {
    const { other } = this.store.get();
    if (!other) return;
    if (which === "other") return this.put({ ...other, state: "saved", other: null });
    this.put({ revision: other.revision, canSubmit: null, state: "waiting", other: null });
    this.plan(0);
  }

  /** Sends what waits at once, such as before it is handed in or when the connection is back. */
  hurry = () => {
    if (this.store.get().state === "waiting") this.plan(0);
  };

  /** True once everything is on the server, and false when something keeps it from getting there. */
  settled(): Promise<boolean> {
    this.hurry();
    return new Promise((resolve) => {
      const look = () => {
        const { state, isCutOff, isGone } = this.store.get();
        if (state === "waiting" && !isCutOff && !isGone) return;
        stop();
        resolve(state === "saved" && !isGone);
      };
      const stop = this.store.subscribe(look);
      look();
    });
  }

  stop() {
    this.isStopped = true;
    clearTimeout(this.planned);
    holdTab(this, false);
  }

  private put(change: Partial<KeptDraft>) {
    this.store.set({ ...this.store.get(), ...change });
    holdTab(this, !this.isStopped && this.store.get().state !== "saved");
  }
  private plan(wait: number) {
    clearTimeout(this.planned);
    this.planned = setTimeout(() => void this.save(), wait);
  }

  private async save() {
    const sent = this.store.get();
    // A newer change during a request is sent after it.
    if (sent.state !== "waiting" || this.isSending || this.isStopped || sent.isGone) return;
    const { revision, plan, paragraphs, fileIds } = sent;
    const body = saveWorkRequestSchema.safeParse({ revision, plan: cleanWords(plan), paragraphs, fileIds });
    if (!body.success) return this.put({ state: "tooLong" });
    this.isSending = true;
    const result = await this.wires.send(body.data);
    this.isSending = false;
    if (this.isStopped) return;
    if (!result.ok) return this.refused(sent, result.failure);
    this.failed = 0;
    this.arrived(sent, result.data.revision, result.data.canSubmit);
  }

  /** `sent` is on the server. What was typed meanwhile still has to go. */
  private arrived(sent: Comparable, revision: number, canSubmit: boolean | null = null) {
    this.unclear = [];
    const isDone = isSame(this.store.get(), sent);
    this.put({ revision, canSubmit, state: isDone ? "saved" : "waiting", other: null, isCutOff: false });
    if (!isDone) this.plan(0);
  }

  private async refused(sent: KeptDraft, failure: Failure) {
    const { code } = failure;
    if (sessionHasEnded(failure)) {
      if (await this.wires.sessionBack()) return this.plan(0);
      return this.again();
    }
    if (code === "NOT_FOUND" || code === "FORBIDDEN") return this.put({ isGone: true });
    if (code === "CONFLICT") {
      const found = await this.wires.look();
      if (this.isStopped) return;
      if (found === null) return this.put({ isGone: true });
      if ("code" in found) return this.again();
      const other = writingOf(found);
      // The reply to an earlier try was lost, so the server has it already.
      if (isSame(other, sent)) return this.arrived(sent, other.revision);
      if (this.unclear.some((earlier) => isSame(other, earlier))) {
        this.unclear = [];
        this.put({ revision: other.revision });
        return this.plan(0);
      }
      return this.put({ state: "conflict", other, isCutOff: false });
    }
    if (code === "VALIDATION_FAILED" || code === "PAYLOAD_TOO_LARGE") {
      if (isSame(this.store.get(), sent)) return this.put({ state: "refused", isCutOff: false });
      return this.plan(0);
    }
    this.unclear.push(sent);
    this.again("retryAfterSeconds" in failure ? (failure.retryAfterSeconds ?? 0) : 0);
  }

  private again(atLeast = 0) {
    this.put({ isCutOff: true });
    const wait = triesAfter[Math.min(this.failed++, triesAfter.length - 1)]!;
    this.plan(Math.max(wait, atLeast) * 1000);
  }
}

/** Names the upload of a task's file. */
export const workUpload = (taskId: string) => `task ${taskId}`;
export const taskPath = (id: string): `/${string}` => `/tasks/${encodeURIComponent(id)}`;

const wires = (taskId: string, locale: Locale): Wires => ({
  send: (body) => callApi({ method: "PUT", path: withQuery(`${taskPath(taskId)}/draft`, { locale }), body, reply: savedWorkSchema }),
  async look() {
    const found = await callApi({ method: "GET", path: withQuery(taskPath(taskId), { locale }), reply: studentTaskSchema });
    if (found.ok) return found.data.draft;
    return found.failure.code === "NOT_FOUND" ? null : found.failure;
  },
  async sessionBack() {
    await viewerResource.load();
    return sameSessionReturned();
  },
});

const keepers = new Map<string, DraftKeeper>();
atSignOut(() => {
  for (const keeper of keepers.values()) keeper.stop();
  keepers.clear();
});

/** The same one for as long as the tab is open. */
export function draftKeeperOf(taskId: string, draft: ServerDraft, locale: Locale): DraftKeeper {
  const keeper = keepers.get(taskId) ?? new DraftKeeper(draft, wires(taskId, locale));
  keepers.set(taskId, keeper);
  keeper.take(draft);
  return keeper;
}

/** What this tab still has of a task that has closed, and the server does not. */
export function unsavedOf(taskId: string): Writing | null {
  const kept = keepers.get(taskId)?.store.get();
  return kept && kept.state !== "saved" ? kept : null;
}
