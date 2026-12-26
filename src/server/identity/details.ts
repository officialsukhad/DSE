import "server-only";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import type { FieldError } from "../../contracts/api";

export interface Names {
  readonly firstName: string;
  readonly lastName: string | null;
}

/** What the shared schemas cannot see. Returns the fields to correct. */
export function checkDetails({ firstName, lastName, phone }: Names & { readonly phone: string }): FieldError[] {
  const wrong: string[] = [];
  if (!isReadableName(firstName)) wrong.push("firstName");
  if (lastName !== null && !isReadableName(lastName)) wrong.push("lastName");
  if (!canExist(phone)) wrong.push("phone");
  return wrong.map((path) => ({ path, code: "INVALID_FORMAT" }));
}

/** The same checks for a parent's contact. */
export function checkContact({ name, phone }: { readonly name: string; readonly phone: string }): FieldError[] {
  const wrong = [...(isReadableName(name) ? [] : ["name"]), ...(canExist(phone) ? [] : ["phone"])];
  return wrong.map((path) => ({ path, code: "INVALID_FORMAT" }));
}

const canExist = (phone: string) => parsePhoneNumberFromString(phone)?.isPossible() === true;

/** The person's phone. Nobody checks that it is theirs. The latest one they typed is in `pendingNumber`. */
export const savedPhone = (phone: { readonly pendingNumber: string | null; readonly verifiedNumber: string | null }) =>
  phone.pendingNumber ?? phone.verifiedNumber;

/** Refuses a name that shows as nothing, and one that turns the text around it backwards. */
function isReadableName(name: string): boolean {
  const visible = name.replace(/\p{Default_Ignorable_Code_Point}/gu, "");
  return /[\p{L}\p{N}]/u.test(visible) && !/[\u202A-\u202E\u2066-\u2069]/.test(name);
}

/** The name in the order its owner chose. Chinese names have no space between their parts. */
export function displayName({ firstName, lastName }: Names, order: "firstNameFirst" | "lastNameFirst"): string {
  if (lastName === null) return firstName;
  const parts = order === "firstNameFirst" ? [firstName, lastName] : [lastName, firstName];
  const isChinese = parts.every((part) => /^\p{Script=Han}+$/u.test(part));
  return parts.join(isChinese ? "" : " ");
}

/** Enough for its owner to recognise, such as `c•••@example.com` or `+852 •••• 00`. */
export function partlyHidden(destination: string): string {
  const at = destination.lastIndexOf("@");
  if (at > 0) return `${[...destination][0]}•••${destination.slice(at)}`;
  const country = parsePhoneNumberFromString(destination)?.countryCallingCode;
  return `${country ? `+${country} ` : ""}•••• ${destination.slice(-2)}`;
}
