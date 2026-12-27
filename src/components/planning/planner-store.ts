import { atSignOut } from "../identity/drafts";
import { createStore } from "../identity/store";
import type { CalendarView } from "./calendar-grid";
import { readyTimer } from "./focus-timer";

/** What the planner shows, and the timer that runs. Both stay while the student is on another page or changes the language. */
export const plannerView = createStore<{ view: CalendarView; day: string | null }>({ view: "week", day: null });
export const studyTimer = createStore(readyTimer);
export type PendingSession = { id: string; entryId: string | null; subject: string | null; endedAt: string; seconds: number };
/** What is studied, and a finished session that the server has not confirmed yet. */
export const studySession = createStore<{ entry: { id: string; title: string; subject: string | null } | null; pending: PendingSession | null }>({ entry: null, pending: null });

for (const store of [plannerView, studyTimer, studySession]) atSignOut(store.reset);
