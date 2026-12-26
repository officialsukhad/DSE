import { formDrafts } from "../identity/drafts";
import { useStore } from "../identity/store";

/**
 * What is typed in one form. It outlives a change of language and an ended session, and goes when the page changes.
 * `id` is unique on the page, with the record it is about.
 */
export function useFormDraft<Values extends object>(id: string, initial: Values) {
  const values = (useStore(formDrafts)[id] as Values | undefined) ?? initial;
  const current = () => (formDrafts.get()[id] as Values | undefined) ?? initial;
  return {
    values,
    change: (part: Partial<Values>) => formDrafts.set({ ...formDrafts.get(), [id]: { ...current(), ...part } }),
    reset: () => formDrafts.set(Object.fromEntries(Object.entries(formDrafts.get()).filter(([key]) => key !== id))),
  };
}
