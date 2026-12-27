const holding = new Set<object>();
const ask = (event: BeforeUnloadEvent) => event.preventDefault();

/**
 * The browser asks before the tab closes while anyone still holds it, on whatever page the student is. The browser shows its
 * own words. Moving inside the site is not asked about, because nothing is lost by it.
 */
export function holdTab(owner: object, isHeld: boolean): void {
  if (isHeld) holding.add(owner);
  else holding.delete(owner);
  if (typeof window === "undefined") return;
  if (holding.size > 0) window.addEventListener("beforeunload", ask);
  else window.removeEventListener("beforeunload", ask);
}
