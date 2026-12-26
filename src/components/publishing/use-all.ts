import { useEffect, useState } from "react";
import type { z } from "zod";
import { withQuery } from "../catalogue/public-read";
import { callApi } from "../identity/api-client";
import { viewerResource } from "../identity/resource";
import { sameSessionReturned, sessionHasEnded } from "../identity/session-return";

type Page<Item> = { items: Item[]; nextCursor: string | null };

/** Far more than anyone picks from. It only stops a list that never ends. */
const maximumPages = 20;

/** Reads every page of a list, for a field that offers all of it. Null as the path reads nothing. */
export function useAll<Item>(path: `/${string}` | null, reply: z.ZodType<Page<Item>>) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ path: string; items: Item[] | null } | null>(null);
  useEffect(() => {
    if (!path) return;
    const stop = new AbortController();
    void (async () => {
      const items: Item[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < maximumPages; page++) {
        const result = await callApi({ method: "GET", path: withQuery(path, { limit: "100", cursor }), reply, signal: stop.signal });
        if (stop.signal.aborted) return;
        if (!result.ok) {
          setLoaded({ path, items: null });
          if (!sessionHasEnded(result.failure)) return;
          await viewerResource.load();
          if ((await sameSessionReturned()) && !stop.signal.aborted) setAttempt((count) => count + 1);
          return;
        }
        items.push(...result.data.items);
        if (!result.data.nextCursor) break;
        cursor = result.data.nextCursor;
      }
      setLoaded({ path, items });
    })();
    return () => stop.abort();
  }, [path, reply, attempt]);
  const current = loaded?.path === path ? loaded : null;
  return { items: current?.items ?? null, hasFailed: current !== null && current.items === null, reload: () => setAttempt((count) => count + 1) };
}
