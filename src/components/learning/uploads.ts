import {
  filePurposes,
  fileSchema,
  newFileResponseSchema,
  type FilePurpose,
  type FileRecord,
  type Upload,
} from "../../contracts/materials";
import { callApi, type Failure } from "../identity/api-client";
import { atSignOut } from "../identity/drafts";
import { viewerResource } from "../identity/resource";
import { sessionHasEnded } from "../identity/session-return";
import { createStore } from "../identity/store";
import { holdTab } from "./before-closing";
import { smallerPicture } from "./smaller-picture";

/**
 * Files on their way to the server. They go on while someone looks at another page or changes the language, and stop at
 * sign-out. Nothing is kept on the computer: closing the tab ends them.
 */
export type UploadState = { name: string } & (
  | { step: "starting" | "checking" }
  /** All of a video is there. Its page asks whether it is ready. */
  | { step: "sent" }
  /** Real progress, from the browser. */
  | { step: "sending"; percent: number }
  /** Null when the bytes did not arrive. */
  | { step: "failed"; failure: Failure | null }
  | { step: "refused"; because: NonNullable<FileRecord["refusedBecause"]> }
  /** Still being checked after the longest wait. */
  | { step: "slow"; fileId: string }
  | { step: "ready"; file: FileRecord }
);

export const uploads = createStore<Readonly<Record<string, UploadState>>>({});
/** Takes a finished file, whatever page is open by then. */
type Receive = (file: FileRecord) => void;
const running = new Map<string, { stop: AbortController; again: () => void; receive: Receive | undefined }>();

export const isMoving = (state: UploadState | undefined) => state?.step === "starting" || state?.step === "sending" || state?.step === "checking";
/** The key of an upload starts with the person, and `id` is the rest. */
export const uploadOf = (all: Readonly<Record<string, UploadState>>, id: string) => Object.entries(all).find(([key]) => key.endsWith(` ${id}`));
// Leaving the site would stop them.
uploads.subscribe(() => holdTab(uploads, Object.values(uploads.get()).some(isMoving)));

export function forgetUpload(key: string) {
  running.get(key)?.stop.abort();
  running.delete(key);
  uploads.set(Object.fromEntries(Object.entries(uploads.get()).filter(([other]) => other !== key)));
}
export const sendAgain = (key: string) => running.get(key)?.again();

atSignOut(() => {
  for (const key of Object.keys(uploads.get())) forgetUpload(key);
});

const askEverySeconds = 2;
const longestWaitSeconds = 120;

const types: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  csv: "text/csv",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};
/** By the ending of the name first, because Windows calls a CSV file a spreadsheet. */
export const typeOf = ({ name, type }: File) => types[name.split(".").at(-1)?.toLowerCase() ?? ""] ?? type;

/** A name without what the server refuses, short enough, with its ending. */
export function safeName(name: string): string {
  const clean = name.normalize("NFC").replaceAll(/[\p{Cc}\p{Cs}]/gu, "").trim() || "file";
  if (clean.length <= 200) return clean;
  const ending = /\.\w{1,5}$/.exec(clean)?.[0] ?? "";
  return clean.slice(0, 200 - ending.length).trim() + ending;
}

/** What the page can already see is wrong, before anything is sent. The server looks at the content too. */
export function wrongWith(purpose: FilePurpose, file: File): "wrongType" | "tooLarge" | "unreadable" | null {
  const { types: allowed, maximumBytes } = filePurposes[purpose];
  if (!(allowed as readonly string[]).includes(typeOf(file))) return "wrongType";
  if (file.size === 0) return "unreadable";
  return file.size > maximumBytes ? "tooLarge" : null;
}

function begin(key: string, name: string, again: () => void, receive?: Receive) {
  running.get(key)?.stop.abort();
  const stop = new AbortController();
  running.set(key, { stop, again, receive });
  const { signal } = stop;
  const set = (state: UploadState) => {
    if (!signal.aborted) uploads.set({ ...uploads.get(), [key]: state });
  };
  return {
    signal,
    set,
    /** Handed over first, so that at no moment the file is nowhere. */
    finish(file: FileRecord) {
      if (signal.aborted) return;
      if (!receive) return set({ name, step: "ready", file });
      receive(file);
      forgetUpload(key);
    },
    fail(failure: Failure | null) {
      set({ name, step: "failed", failure });
      // Signing in again opens on top of the page.
      if (failure && !signal.aborted && sessionHasEnded(failure)) void viewerResource.load();
    },
  };
}
type Run = ReturnType<typeof begin>;

/**
 * Sends one file and waits until the server has looked at it. Without `receive`, the finished file waits for the page that
 * started it.
 */
export function sendFile(key: string, purpose: FilePurpose, file: File, receive?: Receive): void {
  const name = safeName(file.name);
  const run = begin(key, name, () => sendFile(key, purpose, file, receive), receive);
  void (async () => {
    run.set({ name, step: "starting" });
    const sent = await smallerPicture(purpose, file, typeOf(file));
    if (run.signal.aborted) return;
    const body = { purpose, name: safeName(sent.name), type: typeOf(sent), bytes: sent.size };
    const made = await callApi({ method: "POST", path: "/files", body, idempotencyKey: crypto.randomUUID(), reply: newFileResponseSchema });
    if (run.signal.aborted) return;
    if (!made.ok) return run.fail(made.failure);
    if (!(await sendBytes(made.data.upload, sent, name, run))) return run.fail(null);
    run.set({ name, step: "checking" });
    const path = `/files/${encodeURIComponent(made.data.file.id)}` as const;
    const complete = { method: "POST", path: `${path}/complete`, idempotencyKey: crypto.randomUUID(), reply: fileSchema } as const;
    let done = await callApi(complete);
    // The reply can be lost although the server has the file. Asking again changes nothing.
    if (!done.ok && done.failure.code === "LOST") done = await callApi(complete);
    if (run.signal.aborted) return;
    if (!done.ok) return run.fail(done.failure);
    await waitUntilChecked(done.data, name, run);
  })();
}

async function waitUntilChecked(first: FileRecord, name: string, run: Run) {
  let file = first;
  for (let waited = 0; !run.signal.aborted; waited += askEverySeconds) {
    if (file.state === "ready") return run.finish(file);
    if (file.state === "refused") return run.set({ name, step: "refused", because: file.refusedBecause ?? "unreadable" });
    if (waited >= longestWaitSeconds) return run.set({ name, step: "slow", fileId: file.id });
    await new Promise((resolve) => setTimeout(resolve, askEverySeconds * 1000));
    const asked = await callApi({ method: "GET", path: `/files/${encodeURIComponent(file.id)}`, reply: fileSchema, signal: run.signal });
    if (asked.ok) file = asked.data;
  }
}

/** Looks again at a file that took very long to check. */
export function checkAgain(key: string) {
  const state = uploads.get()[key];
  const before = running.get(key);
  if (state?.step !== "slow" || !before) return;
  const run = begin(key, state.name, before.again, before.receive);
  run.set({ name: state.name, step: "checking" });
  void callApi({ method: "GET", path: `/files/${encodeURIComponent(state.fileId)}`, reply: fileSchema }).then((asked) =>
    asked.ok ? waitUntilChecked(asked.data, state.name, run) : run.fail(asked.failure),
  );
}

/** Sends the bytes of a video to where the server said. `again` asks the server for a new place. */
export function sendVideo(key: string, upload: Upload, file: File, again: () => void): void {
  const name = safeName(file.name);
  const run = begin(key, name, again);
  void sendBytes(upload, file, name, run).then((isSent) => (isSent ? run.set({ name, step: "sent" }) : run.fail(null)));
}

function sendBytes(upload: Upload, file: File, name: string, run: Run): Promise<boolean> {
  const onProgress = (sent: number, total: number) => run.set({ name, step: "sending", percent: total > 0 ? Math.floor((sent / total) * 100) : 0 });
  onProgress(0, file.size);
  return upload.kind === "put" ? put(upload, file, onProgress, run.signal) : resumable(upload, file, onProgress, run.signal);
}

type OnProgress = (sent: number, total: number) => void;

/** `fetch` cannot say how much has been sent, so this is the older way. */
function put(upload: Extract<Upload, { kind: "put" }>, file: File, onProgress: OnProgress, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("PUT", upload.url);
    for (const [header, value] of Object.entries(upload.headers)) request.setRequestHeader(header, value);
    request.upload.onprogress = ({ loaded, total }) => onProgress(loaded, total);
    request.onload = () => resolve(request.status >= 200 && request.status < 300);
    request.onerror = request.onabort = () => resolve(false);
    signal.addEventListener("abort", () => request.abort());
    request.send(file);
  });
}

async function resumable(upload: Extract<Upload, { kind: "tus" }>, file: File, onProgress: OnProgress, signal: AbortSignal): Promise<boolean> {
  const { Upload: Resumable } = await import("tus-js-client");
  if (signal.aborted) return false;
  return new Promise((resolve) => {
    const sending = new Resumable(file, {
      endpoint: upload.endpoint,
      headers: upload.headers,
      metadata: { filetype: typeOf(file), title: safeName(file.name) },
      retryDelays: [0, 2000, 5000, 10_000, 20_000],
      // It would keep the address of the upload on this computer.
      storeFingerprintForResuming: false,
      onProgress: (sent, total) => onProgress(sent, total ?? file.size),
      onSuccess: () => resolve(true),
      onError: () => resolve(false),
    });
    signal.addEventListener("abort", () => {
      void sending.abort();
      resolve(false);
    });
    sending.start();
  });
}
