import type { FieldError } from "../../contracts/api";
import type { PersonDraft } from "./drafts";
import { internationalPhone, isPlausiblePhone } from "./phone";

/** What was typed, in the shape that the server expects. The contract's schema then checks it. */
export function personRequest(draft: PersonDraft) {
  return {
    firstName: draft.firstName,
    lastName: draft.hasOneName ? null : draft.lastName,
    // The order means nothing with one name, but the server needs one.
    nameOrder: draft.hasOneName ? ("firstNameFirst" as const) : (draft.nameOrder ?? undefined),
    phone: internationalPhone(draft.phoneRegion, draft.phoneNumber),
  };
}

export function phoneErrors(phone: string): FieldError[] {
  return isPlausiblePhone(phone) ? [] : [{ path: "phone", code: "INVALID_FORMAT" }];
}
