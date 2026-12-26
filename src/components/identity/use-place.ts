import { useLocale } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import type { Viewer } from "../../contracts/viewer";
import { placeFor, safeNext, type StepPage } from "./place";
import { useResource, viewerResource } from "./resource";
import { isReady, pageOwner } from "./session-return";
import { useStore } from "./store";

/** `signedOut` is for registering and recovery. */
type Audience = StepPage | "signedOut";

/**
 * Reads who is signed in, and moves the person on when this page is not where they belong.
 * `isHeld` keeps them here while the page shows something that cannot be shown again.
 */
export function usePlace(page: Audience, isHeld = false) {
  const locale = useLocale();
  const next = safeNext(useSearchParams().get("next"), locale);
  const { data, failure } = useResource(viewerResource);

  const viewer: Viewer | null = data?.viewer ?? null;
  const place = data && placeFor(viewer, locale, next);
  const belongsHere = isHeld || (page === "signedOut" ? viewer === null : place?.page === page);
  const moveTo = place && !belongsHere ? place.href : null;
  useMove(moveTo);

  return { locale, next, viewer, failure, isLoading: !failure && (!data || moveTo !== null) };
}

/**
 * For pages that need every step to be done. Someone who is not ready goes to sign in first.
 * Once the page is open it stays, also when the session ends: `SessionDialog` then asks the person to sign in on top.
 */
export function useSignedIn() {
  const locale = useLocale();
  const path = usePathname();
  // With what follows the "?", which can name one item on the page.
  const query = useSearchParams().toString();
  const next = safeNext(query ? `${path}?${query}` : path, locale);
  const { data, failure } = useResource(viewerResource);
  const owner = useStore(pageOwner);

  const current = data?.viewer ?? null;
  const ready = isReady(current) ? current : null;
  // Someone else's page. `SessionDialog` loads it again from nothing.
  const isOther = ready !== null && owner !== null && ready.id !== owner.id;
  const viewer = isOther ? null : (ready ?? owner);
  useEffect(() => {
    if (ready && !isOther) pageOwner.set(ready);
  }, [ready, isOther]);
  useEffect(() => pageOwner.reset, []);
  useMove(data && !viewer && !isOther ? placeFor(current, locale, next).href : null);

  return { viewer, failure: viewer ? null : failure, isLoading: !viewer && !failure };
}

function useMove(to: string | null) {
  const router = useRouter();
  useEffect(() => {
    if (to) router.replace(to);
  }, [to, router]);
}
