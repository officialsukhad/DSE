import { useEffect, useState } from "react";
import type { z } from "zod";
import { createResource, useResource, viewerResource } from "../identity/resource";
import { sameSessionReturned, sessionHasEnded } from "../identity/session-return";

/**
 * Reads something of the signed-in person for as long as the page is open.
 * It is never shared, so the next person on this device cannot see it.
 */
export function useOwn<T>(path: `/${string}`, reply: z.ZodType<T>) {
  const [resource] = useState(() => createResource(path, reply));
  const loaded = useResource(resource);
  const { failure } = loaded;
  // The session may have ended elsewhere, or access was taken away. The page then follows who is signed in now.
  useEffect(() => {
    if (!failure || !(sessionHasEnded(failure) || failure.code === "FORBIDDEN" || failure.code === "ACTION_FORBIDDEN")) return;
    void viewerResource
      .load()
      .then(sameSessionReturned)
      .then((hasReturned) => (hasReturned ? resource.load() : undefined));
  }, [failure, resource]);
  return { ...loaded, reload: resource.load, set: resource.set };
}
