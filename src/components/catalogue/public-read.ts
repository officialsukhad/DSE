import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { callApi, type Failure } from "../identity/api-client";

type Path = `/${string}`;
type Loaded<T> = { key: string; data: T | null; failure: Failure | null };

/**
 * Reads something public, and reads again when the address changes.
 * An older reply never replaces a newer one: its request is stopped and its result is ignored.
 * `initial` is what the server already read for this page. Null as the path reads nothing.
 */
export function usePublicRead<T>(path: Path | null, reply: z.ZodType<T>, initial: T | null = null) {
  const [attempt, setAttempt] = useState(0);
  const key = `${attempt} ${path}`;
  const [loaded, setLoaded] = useState<Loaded<T> | null>(() => (initial ? { key, data: initial, failure: null } : null));
  const [given] = useState(() => (initial ? key : null));

  useEffect(() => {
    if (!path || key === given) return;
    const stop = new AbortController();
    void callApi({ method: "GET", path, reply, signal: stop.signal }).then((result) => {
      if (stop.signal.aborted) return;
      setLoaded({ key, data: result.ok ? result.data : null, failure: result.ok ? null : result.failure });
    });
    return () => stop.abort();
  }, [key, path, reply, given]);

  const current = loaded?.key === key ? loaded : null;
  return {
    data: current?.data ?? null,
    failure: current?.failure ?? null,
    isLoading: path !== null && current === null,
    /** The last thing read, which may belong to the address before this one. */
    previous: loaded?.data ?? null,
    retry: () => setAttempt((count) => count + 1),
  };
}

type Page<Item> = { items: Item[]; nextCursor: string | null };

export const withQuery = (path: Path, query: Readonly<Record<string, string | undefined>>): Path => {
  const known = Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined);
  const text = new URLSearchParams(known).toString();
  return text ? `${path}${path.includes("?") ? "&" : "?"}${text}` : path;
};

/** A public list that comes in pages. Another address starts it over. */
export function usePublicList<Item>(path: Path, reply: z.ZodType<Page<Item>>) {
  const first = usePublicRead(path, reply);
  const [more, setMore] = useState<(Page<Item> & { after: Page<Item>; failure: Failure | null }) | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const isBusy = useRef(false);

  const extra = more?.after === first.data ? more : null;
  const nextCursor = extra ? extra.nextCursor : (first.data?.nextCursor ?? null);

  const showMore = async () => {
    const after = first.data;
    if (!after || !nextCursor || isBusy.current) return;
    isBusy.current = true;
    setIsAdding(true);
    const result = await callApi({ method: "GET", path: withQuery(path, { cursor: nextCursor }), reply });
    isBusy.current = false;
    setIsAdding(false);
    const items = extra?.items ?? [];
    setMore(
      result.ok
        ? { after, items: [...items, ...result.data.items], nextCursor: result.data.nextCursor, failure: null }
        : { after, items, nextCursor, failure: result.failure },
    );
  };

  return {
    ...first,
    items: first.data ? [...first.data.items, ...(extra?.items ?? [])] : null,
    hasMore: nextCursor !== null,
    showMore,
    isAdding,
    moreFailure: extra?.failure ?? null,
  };
}
