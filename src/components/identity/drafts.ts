import { createContext, useContext } from "react";
import type { CourseType } from "../../contracts/catalogue";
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
export const newCourseDraft = createStore({ title: { en: "", "zh-HK": "" }, type: "fullSyllabus" as CourseType, subject: "" });
export const subjectDraft = createStore({
  name: { en: "", "zh-HK": "" },
  levels: "",
  levelsReviewed: false,
  hidden: false,
});
/** What someone is deciding about a course or an item: publishing it at a time, or giving a reason. */
export const decisionDraft = createStore({ on: "", action: "", note: "", isLater: false, time: "" });
/** What is typed in the forms about orders, refunds, coupons and tickets, by form. */
export const formDrafts = createStore<Readonly<Record<string, unknown>>>({});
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
  newCourseDraft,
  subjectDraft,
  decisionDraft,
  formDrafts,
  openEditor,
];

/**
 * Courses and site content that someone is writing, by person and item. Long work stays while they look at other pages,
 * until it is saved, dropped, or they sign out.
 */
export const keptWork = createStore<Readonly<Record<string, { version: number; form: unknown }>>>({});

/** Called when the page changes, so nothing typed reaches the next page. */
export function clearPageDrafts() {
  for (const store of drafts) store.reset();
}

const kept = new Set<() => void>([() => keptWork.reset()]);
/** For parts of the site that keep something of their own in memory until sign-out. */
export const atSignOut = (clear: () => void) => void kept.add(clear);

/** Called at sign-out, so nothing typed reaches the next person. */
export function clearDrafts() {
  clearPageDrafts();
  for (const clear of kept) clear();
}
