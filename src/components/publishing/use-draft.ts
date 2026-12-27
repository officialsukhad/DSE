import { useEffect, useMemo } from "react";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { keptWork } from "../identity/drafts";
import { useStore } from "../identity/store";

/** Saving takes this much at most, with the rest of the request. */
const maximumBytes = 256 * 1024;

export type DraftWork<Form> = {
  form: Form;
  change: (part: Partial<Form>) => void;
  /** Something typed is not saved. */
  isChanged: boolean;
  /** Someone else has saved since this text was started. */
  isOutdated: boolean;
  /** Keeps the typed text, to be saved over the newest version. */
  keepMine: () => void;
  drop: () => void;
  /** After a save. What was typed meanwhile stays. */
  saved: (sent: Form, version: number) => void;
};

/** For an item that got its identifier only now: what is typed and not saved goes with it. */
export function carryDraft(viewerId: string, from: string, to: string) {
  const { [`${viewerId} ${from}`]: work, ...others } = keptWork.get();
  if (work) keptWork.set({ ...others, [`${viewerId} ${to}`]: work });
}

/** What someone is writing about one item, until it is saved. `saved` is the form of what the server has. */
export function useDraft<Form extends object>(item: string, version: number, savedForm: Form): DraftWork<Form> {
  const viewer = useWorkspaceViewer();
  const key = `${viewer?.id} ${item}`;
  const all = useStore(keptWork);
  const kept = all[key] as { version: number; form: Form } | undefined;
  const isChanged = kept !== undefined;

  const set = (work: { version: number; form: Form } | null) => {
    const others = Object.entries(keptWork.get()).filter(([other]) => other !== key);
    keptWork.set(Object.fromEntries(work ? [...others, [key, work]] : others));
  };
  // The browser asks before the tab closes. Moving inside the site keeps the text.
  useEffect(() => {
    if (!isChanged) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [isChanged]);

  const form = kept?.form ?? savedForm;
  return {
    form,
    change(part) {
      const now = keptWork.get()[key] as typeof kept;
      const next = { ...(now?.form ?? savedForm), ...part };
      // Back to what is saved.
      const isSame = (now?.version ?? version) === version && JSON.stringify(next) === JSON.stringify(savedForm);
      set(isSame ? null : { version: now?.version ?? version, form: next });
    },
    isChanged,
    isOutdated: kept !== undefined && kept.version !== version,
    keepMine: () => kept && set({ version, form: kept.form }),
    drop: () => set(null),
    saved(sent, newVersion) {
      const now = keptWork.get()[key] as typeof kept;
      set(now && now.form !== sent ? { version: newVersion, form: now.form } : null);
    },
  };
}

export type DraftSize = "fits" | "near" | "tooLarge";

export function useDraftSize(input: unknown): DraftSize {
  return useMemo(() => {
    // The version and the names around the text need a little room too.
    const bytes = new TextEncoder().encode(JSON.stringify(input)).length + 100;
    return bytes > maximumBytes ? "tooLarge" : bytes > maximumBytes * 0.85 ? "near" : "fits";
  }, [input]);
}
