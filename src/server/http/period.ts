import "server-only";
import { ApiError } from "./api-error";

/** The longest time that one request for figures may cover. */
export const mostDays = 366;

/** Days in Hong Kong, both included. */
export function checkPeriod({ from, to }: { readonly from: string; readonly to: string }): void {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days < 1 || days > mostDays) throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "to", code: "INVALID_FORMAT" }] });
}
