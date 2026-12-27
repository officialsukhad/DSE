import "server-only";
import { z } from "zod";
import { slugSchema } from "../../contracts/catalogue";
import { daySchema } from "../../contracts/learning";
import { ApiError } from "./api-error";

/** A part of the address, counted from its end: 0 is the last one. */
export function pathPart(request: Request, fromEnd = 0): string {
  const part = new URL(request.url).pathname.split("/").at(-1 - fromEnd) ?? "";
  try {
    return decodeURIComponent(part);
  } catch {
    throw new ApiError("NOT_FOUND");
  }
}

/** The same, for the identifier of a record. Anything else cannot be found. */
export function pathId(request: Request, fromEnd = 0): string {
  const result = z.uuid().safeParse(pathPart(request, fromEnd));
  if (!result.success) throw new ApiError("NOT_FOUND");
  return result.data.toLowerCase();
}

/** The same, for the readable address of something public. */
export function pathSlug(request: Request, fromEnd = 0): string {
  const result = slugSchema.safeParse(pathPart(request, fromEnd));
  if (!result.success) throw new ApiError("NOT_FOUND");
  return result.data;
}

/** The same, for a day such as `2027-01-31`. */
export function pathDay(request: Request, fromEnd = 0): string {
  const result = daySchema.safeParse(pathPart(request, fromEnd));
  if (!result.success) throw new ApiError("NOT_FOUND");
  return result.data;
}
