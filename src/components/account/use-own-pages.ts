import { useState } from "react";
import type { z } from "zod";
import { withQuery } from "../catalogue/public-read";
import { callApi, type Failure } from "../identity/api-client";
import { useOwn } from "./use-own";

type Page<Item> = { items: Item[]; nextCursor: string | null };

/** A list that comes in pages. Each later page is added when the person asks for more. */
export function useOwnPages<Item, Reply extends Page<Item> = Page<Item>>(path: `/${string}`, reply: z.ZodType<Reply & Page<Item>>) {
  const { data: first, failure, reload, set } = useOwn(path, reply);
  const [more, setMore] = useState<(Page<Item> & { after: typeof first }) | null>(null);
  const [moreFailure, setMoreFailure] = useState<Failure | null>(null);

  // Reading the list again starts it over, so older extra pages no longer belong to it.
  const extra = more?.after === first ? more : null;
  const nextCursor = extra ? extra.nextCursor : (first?.nextCursor ?? null);

  const showMore = async () => {
    if (!nextCursor) return;
    setMoreFailure(null);
    const result = await callApi({ method: "GET", path: withQuery(path, { cursor: nextCursor }), reply });
    if (!result.ok) return setMoreFailure(result.failure);
    setMore({ ...result.data, after: first, items: [...(extra?.items ?? []), ...result.data.items] });
  };

  /** Changes items where they are, so the pages that someone opened stay open. */
  const update = (change: (item: Item) => Item) => {
    if (!first) return;
    const next = { ...first, items: first.items.map(change) };
    set(next);
    if (extra) setMore({ ...extra, after: next, items: extra.items.map(change) });
  };

  return {
    /** The first page as it came, for what it says beside the items. */
    first,
    items: [...(first?.items ?? []), ...(extra?.items ?? [])],
    isLoaded: first !== null,
    failure,
    reload,
    hasMore: nextCursor !== null,
    showMore,
    update,
    moreFailure,
  };
}
