import { useEffect, useState } from "react";
import type { z } from "zod";
import { createResource, useResource, viewerResource } from "../identity/resource";

/**
 * Reads something of the signed-in person for as long as the page is open.
 * It is never shared, so the next person on this device cannot see it.
 */
export function useOwn<T>(path: `/${string}`, reply: z.ZodType<T>) {
  const [resource] = useState(() => createResource(path, reply));
  const loaded = useResource(resource);
  const code = loaded.failure?.code;
  // The session may have ended elsewhere. The page then moves to sign-in.
  useEffect(() => {
    if (code === "UNAUTHENTICATED" || code === "PROFILE_INCOMPLETE" || code === "SECOND_STEP_REQUIRED") {
      void viewerResource.load();
    }
  }, [code]);
  return { ...loaded, reload: resource.load };
}
