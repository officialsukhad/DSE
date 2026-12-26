import { useSyncExternalStore } from "react";

const none: readonly string[] = [];

/**
 * A short list kept in this browser only, newest first. It never goes to the server.
 * Some browsers refuse storage, and the list is then empty.
 */
function createRecent(name: string, maximum: number) {
  const key = `dse-celestial.${name}`;
  const listeners = new Set<() => void>();
  let raw: string | null = null;
  let list = none;

  const get = () => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(key);
    } catch {}
    if (stored === raw) return list;
    raw = stored;
    list = parse(stored).slice(0, maximum);
    return list;
  };
  const write = (next: readonly string[]) => {
    try {
      if (next.length === 0) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(next));
    } catch {}
    for (const listener of listeners) listener();
  };
  return {
    get,
    add: (entry: string) => write([entry, ...get().filter((other) => other !== entry)].slice(0, maximum)),
    clear: () => write(none),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function parse(stored: string | null): readonly string[] {
  try {
    const value: unknown = JSON.parse(stored ?? "[]");
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : none;
  } catch {
    return none;
  }
}

export const recentSearches = createRecent("recent-searches", 5);
export const recentCourses = createRecent("recent-courses", 5);

export const useRecent = (recent: typeof recentSearches) => useSyncExternalStore(recent.subscribe, recent.get, () => none);

/** Called at sign-out, so the next person on this device does not see them. */
export function clearRecent() {
  recentSearches.clear();
  recentCourses.clear();
}
