import { useState } from "react";
import { notesResponseSchema, type Note } from "../../contracts/learning";
import { useAll } from "../publishing/use-all";

/** What this page has changed since it read a list, so that the list need not be read again. */
export function useChanges<Item extends { id: string }>() {
  const [changes, setChanges] = useState<ReadonlyMap<string, Item | null>>(new Map());
  const change = (id: string, item: Item | null) => setChanges((before) => new Map(before).set(id, item));
  return {
    in(items: readonly Item[]): Item[] {
      const known = new Set(items.map(({ id }) => id));
      const added = [...changes].flatMap(([id, item]) => (item && !known.has(id) ? item : []));
      return [...added, ...items.flatMap((item) => (changes.has(item.id) ? (changes.get(item.id) ?? []) : item))];
    },
    put: (item: Item) => change(item.id, item),
    remove: (id: string) => change(id, null),
    forget: () => setChanges(new Map()),
  };
}

/** Every note about one thing. */
export function useNotes(path: `/${string}` | null) {
  const { items, hasFailed, reload } = useAll(path, notesResponseSchema);
  const changes = useChanges<Note>();
  return {
    /** Null until they are read. */
    notes: items && changes.in(items),
    hasFailed,
    reload() {
      changes.forget();
      reload();
    },
    put: changes.put,
    remove: changes.remove,
  };
}
