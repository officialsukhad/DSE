import { useState } from "react";
import { notesResponseSchema, type Note } from "../../contracts/learning";
import { useAll } from "../publishing/use-all";

/** Every note about one thing, with what this page has changed since. */
export function useNotes(path: `/${string}` | null) {
  const { items, hasFailed, reload } = useAll(path, notesResponseSchema);
  const [changes, setChanges] = useState<ReadonlyMap<string, Note | null>>(new Map());
  const change = (id: string, note: Note | null) => setChanges((before) => new Map(before).set(id, note));
  const known = new Set(items?.map(({ id }) => id));
  return {
    /** Null until they are read. */
    notes: items && [
      ...items.flatMap((note) => (changes.has(note.id) ? (changes.get(note.id) ?? []) : note)),
      ...[...changes].flatMap(([id, note]) => (note && !known.has(id) ? note : [])),
    ],
    hasFailed,
    reload() {
      setChanges(new Map());
      reload();
    },
    put: (note: Note) => change(note.id, note),
    remove: (id: string) => change(id, null),
  };
}
