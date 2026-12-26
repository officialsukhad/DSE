import { savedCoursesResponseSchema } from "../../contracts/catalogue";
import { callApi, type Failure } from "../identity/api-client";
import { viewerResource } from "../identity/resource";
import { createStore, useStore } from "../identity/store";
import { mayHaveWorked } from "../identity/use-request";

export type SavedList = "wishlist" | "waitlist";

type Saved = {
  /** Whose lists these are. Null while nothing has been read. */
  ownerId: string | null;
  /** What the server last confirmed. */
  wishlist: ReadonlySet<string>;
  waitlist: ReadonlySet<string>;
  isLoaded: boolean;
  /** What the person asked for and the server has not answered yet, by `list/course`. */
  wanted: Readonly<Record<string, boolean>>;
};

const nothing: Saved = { ownerId: null, wishlist: new Set(), waitlist: new Set(), isLoaded: false, wanted: {} };
const saved = createStore(nothing);

/** The last change that was refused. It is shown and read out once, wherever the person is on the page. */
export type SaveProblem = { list: SavedList; failure: Failure };
export const saveProblem = createStore<SaveProblem | null>(null);

const nameOf = (list: SavedList, courseId: string) => `${list}/${courseId}`;
const running = new Set<string>();
let reading: { ownerId: string; done: Promise<void> } | null = null;

/** Reads the lists of the signed-in student. Someone else's are dropped at once. */
function read(ownerId: string): Promise<void> {
  if (saved.get().ownerId !== ownerId) saved.set({ ...nothing, ownerId });
  const done = callApi({ method: "GET", path: "/saved-courses", reply: savedCoursesResponseSchema }).then((result) => {
    if (reading?.done === done) reading = null;
    if (!result.ok || saved.get().ownerId !== ownerId) return;
    const { wishlist, waitlist } = result.data;
    saved.set({ ...saved.get(), wishlist: new Set(wishlist), waitlist: new Set(waitlist), isLoaded: true });
  });
  reading = { ownerId, done };
  return done;
}

/** Hearts call this when they appear. Only the first one reads. */
export function readSavedOnce(ownerId: string) {
  const { ownerId: current, isLoaded } = saved.get();
  if (current === ownerId && (isLoaded || reading?.ownerId === ownerId)) return;
  void read(ownerId);
}

const change = (list: SavedList, courseId: string, isOn: boolean) => {
  const ids = new Set(saved.get()[list]);
  if (isOn) ids.add(courseId);
  else ids.delete(courseId);
  saved.set({ ...saved.get(), [list]: ids });
};

/**
 * Shows the change at once and sends it. If the person changes their mind before the answer, the last wish is sent after it.
 * A refusal puts back what the server last confirmed.
 */
export async function setSaved(ownerId: string, list: SavedList, courseId: string, isOn: boolean): Promise<void> {
  const name = nameOf(list, courseId);
  if (saved.get().ownerId !== ownerId) return;
  saveProblem.set(null);
  saved.set({ ...saved.get(), wanted: { ...saved.get().wanted, [name]: isOn } });
  if (running.has(name)) return;
  running.add(name);

  const isOwn = () => saved.get().ownerId === ownerId;
  let sent: boolean | undefined;
  while (isOwn() && saved.get().wanted[name] !== sent) {
    sent = saved.get().wanted[name]!;
    const result = await callApi({ method: sent ? "PUT" : "DELETE", path: `/${list}/${encodeURIComponent(courseId)}` });
    if (!isOwn()) break;
    if (result.ok) {
      change(list, courseId, sent);
      continue;
    }
    // It may have been saved although the reply was lost, so ask what is true.
    if (mayHaveWorked(result.failure)) await read(ownerId);
    if (["UNAUTHENTICATED", "PROFILE_INCOMPLETE", "ACTION_FORBIDDEN"].includes(result.failure.code)) void viewerResource.load();
    if (isOwn() && saved.get()[list].has(courseId) !== sent) saveProblem.set({ list, failure: result.failure });
    break;
  }
  running.delete(name);
  const wanted = { ...saved.get().wanted };
  delete wanted[name];
  saved.set({ ...saved.get(), wanted });
}

/** Whether a course is on a list, with the person's last press already counted. */
export function useSaved(list: SavedList, courseId: string) {
  const state = useStore(saved);
  const wanted = state.wanted[nameOf(list, courseId)];
  return { isOn: wanted ?? state[list].has(courseId), isPending: wanted !== undefined, isLoaded: state.isLoaded };
}
