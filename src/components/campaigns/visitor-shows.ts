/**
 * How often a visitor saw each banner. The server does not know a visitor, so this browser counts,
 * with nothing but the banners' identifiers. Some browsers refuse storage, and then nothing is counted.
 */
const shownKey = "dse-celestial.banners-shown";
const hiddenKey = "dse-celestial.banners-hidden";
/** In one visit. The number of the campaign is not in what the page gets. */
const mostShows = 3;
const mostKept = 100;

function read(storage: () => Storage, key: string): string[] {
  try {
    const list: unknown = JSON.parse(storage().getItem(key) ?? "[]");
    return Array.isArray(list) ? list.filter((one) => typeof one === "string") : [];
  } catch {
    return [];
  }
}
function add(storage: () => Storage, key: string, id: string) {
  try {
    storage().setItem(key, JSON.stringify([id, ...read(storage, key)].slice(0, mostKept)));
  } catch {}
}
const visit = () => sessionStorage;
const always = () => localStorage;

export const countShow = (id: string) => add(visit, shownKey, id);
export const stopShowing = (id: string) => add(always, hiddenKey, id);
export const isUsedUp = (id: string) => read(always, hiddenKey).includes(id) || read(visit, shownKey).filter((one) => one === id).length >= mostShows;
