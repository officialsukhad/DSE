import { maximumCompared } from "../../contracts/catalogue";
import { createStore, useStore } from "../identity/store";

/** Addresses of the courses chosen to compare. Kept while the tab is open. The compare page has them in its own address. */
const compared = createStore<readonly string[]>([]);

export const useCompared = () => useStore(compared);
export const clearCompared = () => compared.reset();

export function setCompared(slug: string, isChosen: boolean) {
  const others = compared.get().filter((other) => other !== slug);
  if (isChosen && others.length >= maximumCompared) return;
  compared.set(isChosen ? [...others, slug] : others);
}

const separator = ",";
export const comparedQuery = (slugs: readonly string[]) => (slugs.length ? `?courses=${slugs.join(separator)}` : "");
/** The first few different addresses in the page's own address. */
export const readCompared = (query: string | null) =>
  [...new Set(query?.split(separator).filter((slug) => /^[a-z0-9-]{3,80}$/.test(slug)))].slice(0, maximumCompared);
