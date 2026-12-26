import { useLocale } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import type { Viewer } from "../../contracts/viewer";
import { placeFor, safeNext, type StepPage } from "./place";
import { useResource, viewerResource } from "./resource";

/** `signedOut` is for registering and recovery. `signedIn` is for pages that need every step to be done. */
type Audience = StepPage | "signedOut" | "signedIn";

/**
 * Reads who is signed in, and moves the person on when this page is not where they belong.
 * `isHeld` keeps them here while the page shows something that cannot be shown again.
 */
export function usePlace(page: Audience, isHeld = false) {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const wanted = useSearchParams().get("next");
  // Signing in leads back to a page that needs it.
  const next = safeNext(page === "signedIn" ? pathname : wanted, locale);
  const { data, failure } = useResource(viewerResource);

  const viewer: Viewer | null = data?.viewer ?? null;
  const place = data && placeFor(viewer, locale, next);
  const belongsHere =
    isHeld || (page === "signedOut" ? viewer === null : place?.page === (page === "signedIn" ? null : page));
  const moveTo = place && !belongsHere ? place.href : null;
  useEffect(() => {
    if (moveTo) router.replace(moveTo);
  }, [moveTo, router]);

  return { locale, next, viewer, failure, isLoading: !failure && (!data || moveTo !== null) };
}
