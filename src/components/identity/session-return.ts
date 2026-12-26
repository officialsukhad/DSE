import type { Viewer } from "../../contracts/viewer";
import type { Failure } from "./api-client";
import { viewerResource } from "./resource";
import { createStore } from "./store";

/** Whose page is open. It stays when their session ends, so that what they typed is not lost. */
export const pageOwner = createStore<Viewer | null>(null);

export const isReady = (viewer: Viewer | null | undefined): viewer is Viewer => viewer != null && viewer.nextStep === null;

const isBack = (owner: Viewer) => {
  const viewer = viewerResource.store.get().data?.viewer;
  return isReady(viewer) && viewer.id === owner.id;
};

export const sessionHasEnded = ({ code }: Failure) =>
  ["UNAUTHENTICATED", "PROFILE_INCOMPLETE", "SECOND_STEP_REQUIRED"].includes(code);

/**
 * Waits until the page's owner has signed in again. Read the viewer first.
 * False if the session had not ended, or if the page closed meanwhile. Someone else signing in reloads the page.
 */
export function sameSessionReturned(): Promise<boolean> {
  const owner = pageOwner.get();
  if (!owner || isBack(owner)) return Promise.resolve(false);
  return new Promise((resolve) => {
    const check = () => {
      if (pageOwner.get() !== null && !isBack(owner)) return;
      for (const stop of stops) stop();
      resolve(pageOwner.get() !== null);
    };
    const stops = [viewerResource.store.subscribe(check), pageOwner.subscribe(check)];
  });
}
