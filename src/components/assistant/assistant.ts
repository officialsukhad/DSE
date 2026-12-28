import { useEffect } from "react";
import { assistantOptionsSchema } from "../../contracts/assistant";
import { atSignOut } from "../identity/drafts";
import { createResource } from "../identity/resource";
import { useStore } from "../identity/store";

/** What AI is on, and how much is left. The menu, the links and the AI pages follow it. */
export const assistantResource = createResource("/assistant-options", assistantOptionsSchema);
atSignOut(assistantResource.store.reset);

/** Null until it is known, and when it cannot be read. AI is then not offered. */
export function useAssistant(isNeeded = true) {
  useEffect(() => {
    if (isNeeded) assistantResource.loadOnce();
  }, [isNeeded]);
  return useStore(assistantResource.store);
}

/** The server gives up after 30 seconds, so the page waits a little longer than that. */
export const aiTimeoutSeconds = 40;
