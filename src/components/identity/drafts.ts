import { createContext, useContext } from "react";
import type { CodeChallenge } from "../../contracts/identity";
import type { StaffWorkspace } from "../../contracts/staff";
import type { Viewer } from "../../contracts/viewer";
import { createStore } from "./store";

export type PhoneDraft = { phoneRegion: string; phoneNumber: string };

/** What was typed about a person. Never a password or a code. */
export type PersonDraft = PhoneDraft & {
  firstName: string;
  lastName: string;
  hasOneName: boolean;
  nameOrder: "firstNameFirst" | "lastNameFirst" | null;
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

type SecondStepSetup = { setupKey: string; accountLabel: string } | { backupCodes: string[]; viewer: Viewer };

export const createSignInDrafts = () => ({
  signInEmail: createStore(""),
  detailsDraft: createStore(emptyPerson),
  sentCode: createStore<SentCode | null>(null),
  /** Shown once by the server, so it must outlast a second look at who is signed in. */
  secondStepSetup: createStore<SecondStepSetup | null>(null),
});

const pageDrafts = createSignInDrafts();

/** Kept in memory only, so that changing language keeps the step and the typed text. */
export const { signInEmail, detailsDraft, sentCode, secondStepSetup } = pageDrafts;

/** Signing in again on top of a page has drafts of its own, so it never changes what was typed on the page. */
export const SignInDrafts = createContext(pageDrafts);
export const useSignInDrafts = () => useContext(SignInDrafts);
export const useIsOnTop = () => useSignInDrafts() !== pageDrafts;

export const registrationDraft = createStore({ ...emptyPerson, email: "", marketingConsent: false });
export const recoveryEmail = createStore("");
export const newEmailDraft = createStore("");
export const parentDraft = createStore({ name: "", phoneRegion: "HK", phoneNumber: "" });
export const invitationDraft = createStore({ email: "", workspaces: [] as StaffWorkspace[], reason: "" });
/** The new access of the member of staff whose form is open. */
export const accessDraft = createStore({ workspaces: [] as StaffWorkspace[], reason: "" });
/** Which part of the account or staff pages is being changed. */
export const openEditor = createStore<string | null>(null);

const drafts = [
  ...Object.values(pageDrafts),
  registrationDraft,
  recoveryEmail,
  newEmailDraft,
  parentDraft,
  invitationDraft,
  accessDraft,
  openEditor,
];

/** Called when the page changes and at sign-out, so nothing typed reaches the next page or person. */
export function clearDrafts() {
  for (const store of drafts) store.reset();
}
