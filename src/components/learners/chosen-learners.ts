import { maximumBulk } from "../../contracts/operations";
import { atSignOut } from "../identity/drafts";
import { createStore } from "../identity/store";

export type Person = { id: string; name: string };

/** The people picked for one change together. In memory only, because it holds names. */
export const chosenLearners = createStore<readonly Person[]>([]);
atSignOut(chosenLearners.reset);

/** Adds people, up to as many as one change can hold. */
export const choose = (people: readonly Person[]) => {
  const now = chosenLearners.get();
  chosenLearners.set([...now, ...people.filter(({ id }, index) => !now.some((one) => one.id === id) && people.findIndex((one) => one.id === id) === index)].slice(0, maximumBulk));
};
export const leaveOut = (id: string) => chosenLearners.set(chosenLearners.get().filter((one) => one.id !== id));
