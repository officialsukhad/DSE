import { useLocale } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import type { Viewer } from "../../contracts/viewer";
import { callApi } from "./api-client";
import { clearDrafts } from "./drafts";
import { placeFor, safeNext, type StepPage } from "./place";
import { setViewer, useResource, viewerResource } from "./resource";

/** Reads who is signed in, and moves the person on when this page is not where they belong. */
export function usePlace(page: StepPage | "register") {
  const locale = useLocale();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"), locale);
  const { data, failure } = useResource(viewerResource);

  const viewer: Viewer | null = data?.viewer ?? null;
  const place = data && placeFor(viewer, locale, next);
  const belongsHere = page === "register" ? viewer === null : place?.page === page;
  const moveTo = place && !belongsHere ? place.href : null;
  useEffect(() => {
    if (moveTo) router.replace(moveTo);
  }, [moveTo, router]);

  return { locale, next, viewer, failure, isLoading: !failure && (!data || moveTo !== null) };
}

/** Ends the session. The page then moves to sign-in by itself. */
export async function signOutToSignIn(): Promise<void> {
  const result = await callApi({ method: "POST", path: "/auth/sign-out" });
  if (!result.ok) return viewerResource.load();
  clearDrafts();
  setViewer(null);
}
