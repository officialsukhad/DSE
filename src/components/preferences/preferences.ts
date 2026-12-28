import { useEffect } from "react";
import { preferencesSchema } from "../../contracts/requests";
import { createResource, useResource } from "../identity/resource";

/** How this person wants the site to look. It is read once for each visit, and again after it is saved. */
export const preferencesResource = createResource("/account/preferences", preferencesSchema);

/** Applies the display that this person chose to the whole page. The device's own settings always count too. */
export function useDisplay() {
  const display = useResource(preferencesResource).data?.display;
  useEffect(() => {
    if (!display) return;
    const root = document.documentElement;
    root.dataset.motion = display.motion;
    root.dataset.text = display.text;
    root.dataset.contrast = display.contrast;
    return () => {
      delete root.dataset.motion;
      delete root.dataset.text;
      delete root.dataset.contrast;
    };
  }, [display]);
}
