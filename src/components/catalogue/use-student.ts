import { useLocale } from "next-intl";
import { useEffect } from "react";
import { linkedPagePath } from "../../contracts/routes";
import { withNext } from "../identity/place";
import { useResource, viewerResource } from "../identity/resource";
import { readSavedOnce } from "./saved";

/**
 * Who presses a heart. `unknown` while that is being read, `other` for staff, whose hearts are left out.
 * It decides what to show, never what is allowed.
 */
export function useStudent() {
  const { data, failure } = useResource(viewerResource);
  const viewer = data?.viewer ?? null;
  const studentId = viewer?.nextStep === null && viewer.workspaces.includes("student") ? viewer.id : null;
  useEffect(() => {
    if (studentId) readSavedOnce(studentId);
  }, [studentId]);
  if (studentId) return { kind: "student" as const, id: studentId };
  if (!data && !failure) return { kind: "unknown" as const };
  return { kind: viewer?.nextStep === null ? ("other" as const) : ("signedOut" as const) };
}

/** Where to sign in, to come back to the page that is open now. Call it when the person asks. */
export function useSignInAddress() {
  const locale = useLocale();
  return () => withNext(linkedPagePath(locale, "signIn"), location.pathname + location.search);
}
