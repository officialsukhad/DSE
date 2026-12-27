import "server-only";
import { z } from "zod";
import { daySchema } from "../../contracts/learning";

/** `?from=&to=`, both days included, and at most a year. */
export const dayRangeSchema = z.object({ from: daySchema, to: daySchema }).refine(isRange, { path: ["to"] });

export function isRange({ from, to }: { readonly from: string; readonly to: string }): boolean {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return days >= 0 && days < 366;
}
