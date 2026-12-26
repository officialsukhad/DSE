import type { CodeChallenge } from "../../contracts/identity";
import { createStore } from "./store";

/** What was typed about a person. Never a password or a code. */
export type PersonDraft = {
  firstName: string;
  lastName: string;
  hasOneName: boolean;
  nameOrder: "firstNameFirst" | "lastNameFirst" | null;
  phoneRegion: string;
  phoneNumber: string;
};

const emptyPerson: PersonDraft = {
  firstName: "",
  lastName: "",
  hasOneName: false,
  nameOrder: null,
  phoneRegion: "HK",
  phoneNumber: "",
};

/** A sent code, with the server's waiting times turned into moments on this device's clock. */
export type SentCode = Pick<CodeChallenge, "challengeId" | "destination"> & { expiresAt: number; resendAt: number };

export function sentNow({ challengeId, destination, expiresInSeconds, resendInSeconds }: CodeChallenge): SentCode {
  const now = Date.now();
  return {
    challengeId,
    destination,
    expiresAt: now + expiresInSeconds * 1000,
    resendAt: now + resendInSeconds * 1000,
  };
}

/** Kept in memory only, so that changing language keeps the step and the typed text. */
export const signInEmail = createStore("");
export const registrationDraft = createStore({ ...emptyPerson, email: "", marketingConsent: false });
export const detailsDraft = createStore(emptyPerson);
export const sentCode = createStore<SentCode | null>(null);

/** Called when the page changes and at sign-out, so nothing typed reaches the next page or person. */
export function clearDrafts() {
  for (const store of [signInEmail, registrationDraft, detailsDraft, sentCode]) store.reset();
}
