import { courseQuerySchema, type CourseQuery } from "../../contracts/catalogue";

/** In the order they appear in an address, so the same filters always give the same address. */
export const filterKeys = [
  "q",
  "subject",
  "type",
  "form",
  "examYear",
  "teachingLanguage",
  "examLanguage",
  "tutor",
  "minCents",
  "maxCents",
  "sort",
] as const satisfies readonly (keyof CourseQuery)[];
export type FilterKey = (typeof filterKeys)[number];

/** What is chosen, exactly as it stands in the address of the page and of the request. */
export type CourseFilters = Readonly<Partial<Record<FilterKey, string>>>;

/** Reads the page's address. A value that the server would refuse is left out, so an old or edited link still works. */
export function readFilters(params: { get(name: string): string | null }): CourseFilters {
  const filters: Partial<Record<FilterKey, string>> = {};
  for (const key of filterKeys) {
    const value = params.get(key);
    if (value === null || value === "" || !courseQuerySchema.shape[key].safeParse(value).success) continue;
    if (key === "sort" && value === "newest") continue;
    filters[key] = value;
  }
  return filters;
}

/** Changes some filters. An empty value takes one away. */
export function changeFilters(filters: CourseFilters, change: CourseFilters): CourseFilters {
  const next = { ...filters, ...change };
  return Object.fromEntries(filterKeys.flatMap((key) => (next[key] ? [[key, next[key]]] : [])));
}

export function filtersQuery(filters: CourseFilters): string {
  const text = new URLSearchParams(changeFilters(filters, {}) as Record<string, string>).toString();
  return text && `?${text}`;
}

/** Whole dollars as typed, in cents. Null when it is not a price this site could have. */
export function centsOf(dollars: string): string | null {
  const digits = dollars.trim();
  if (!/^\d{1,6}$/.test(digits)) return null;
  const cents = Number(digits) * 100;
  return courseQuerySchema.shape.maxCents.safeParse(cents).success ? String(cents) : null;
}

export const dollarsOf = (cents: string | undefined) => (cents ? String(Math.round(Number(cents) / 100)) : "");
