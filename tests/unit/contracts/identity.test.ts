import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
  accountResponseSchema,
  changeEmailRequestSchema,
  confirmPasswordRequestSchema,
  confirmSecondStepSetupResponseSchema,
  detailsRequestSchema,
  detailsResponseSchema,
  deviceSchema,
  marketingConsentRequestSchema,
  parentContactRequestSchema,
  secondStepSetupResponseSchema,
} from "../../../src/contracts/account";
import {
  availabilityResponseSchema,
  confirmRecoveryRequestSchema,
  registerRequestSchema,
  secondStepRequestSchema,
  signInRequestSchema,
} from "../../../src/contracts/auth";
import { codeChallengeSchema, confirmCodeRequestSchema } from "../../../src/contracts/identity";
import { signedInWorkspaces } from "../../../src/contracts/routes";
import {
  inviteStaffRequestSchema,
  inviteStaffResponseSchema,
  setStaffWorkspacesRequestSchema,
  staffResponseSchema,
  staffWorkspaces,
} from "../../../src/contracts/staff";
import { currentViewerResponseSchema, signInSteps, viewerSchema } from "../../../src/contracts/viewer";
import { testUsers, type TestUser } from "../../support/test-users";

const accepts = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success;

function viewerOf({ email, ...viewer }: TestUser) {
  expect(email).toMatch(/@example\.invalid$/);
  return viewer;
}

const versions = { terms: "draft-1", privacy: "draft-1" };
const password = "a made-up passphrase";
const now = "2026-12-26T09:00:00Z";
const registration = {
  email: "student@example.invalid",
  password,
  firstName: "Tai Man",
  lastName: "Chan",
  nameOrder: "firstNameFirst",
  phone: "+85200000000",
  acceptedTerms: versions,
  marketingConsent: false,
  marketingShown: { wording: "registration-1", language: "zh-HK" },
  language: "zh-HK",
};

describe("registration", () => {
  it.each([
    ["the usual details", {}],
    ["a Chinese name", { firstName: "大文", lastName: "陳", nameOrder: "lastNameFirst" }],
    ["one name only", { lastName: null }],
    ["a password with spaces and any script", { password: "一二三四五六七八九十 一二三四" }],
  ])("accepts %s", (_, change) => {
    expect(accepts(registerRequestSchema, { ...registration, ...change })).toBe(true);
  });

  it.each([
    ["a role", { role: "admin" }],
    ["workspaces", { workspaces: ["admin"] }],
    ["an empty last name", { lastName: " " }],
    ["a missing last name", { lastName: undefined }],
    ["a line break in a name", { firstName: "Tai\nMan" }],
    ["a phone without its country", { phone: "00000000" }],
    ["a phone with spaces", { phone: "+852 0000 0000" }],
    ["a password of 14 characters", { password: "x".repeat(14) }],
    ["a password of 129 characters", { password: "x".repeat(129) }],
    ["no accepted terms", { acceptedTerms: undefined }],
    ["no marketing choice", { marketingConsent: undefined }],
    ["no marketing text", { marketingShown: undefined }],
    ["another language", { language: "fr" }],
  ])("refuses %s", (_, change) => {
    expect(accepts(registerRequestSchema, { ...registration, ...change })).toBe(false);
  });

  it("settles spaces and Unicode form, so that the same name compares as equal", () => {
    const { firstName, email } = registerRequestSchema.parse({
      ...registration,
      firstName: "  Zoe\u0308 ",
      email: " student@example.invalid ",
    });
    expect(firstName).toBe("Zo\u00eb");
    expect(email).toBe("student@example.invalid");
  });

  it("tells the page which terms to show and send back", () => {
    const reply = { registration: false, recovery: true, currentTerms: versions };
    expect(accepts(availabilityResponseSchema, reply)).toBe(true);
  });
});

describe("proof of the marketing choice", () => {
  const change = { marketingConsent: true };
  const shown = (wording: string, language = "zh-HK") => ({ marketingShown: { wording, language } });

  it("names the text of its own page, and its language", () => {
    expect(accepts(registerRequestSchema, { ...registration, ...shown("registration-1") })).toBe(true);
    expect(accepts(marketingConsentRequestSchema, { ...change, ...shown("account-12", "en") })).toBe(true);
  });

  it.each([
    ["no text", {}],
    ["another page's text", shown("registration-1")],
    ["no number", shown("account")],
    ["another language", shown("account-1", "fr")],
    ["no language", { marketingShown: { wording: "account-1" } }],
    ["the text itself", { marketingShown: { wording: "account-1", language: "en", text: "Anything" } }],
  ])("refuses %s", (_, wrong) => {
    expect(accepts(marketingConsentRequestSchema, { ...change, ...wrong })).toBe(false);
  });
});

describe("signing in", () => {
  it("does not reveal the password rule when a short one is typed", () => {
    expect(accepts(signInRequestSchema, { email: "student@example.invalid", password: "x" })).toBe(true);
    expect(accepts(confirmPasswordRequestSchema, { password: "x" })).toBe(true);
    expect(accepts(confirmRecoveryRequestSchema, { challengeId: "c", code: "000000", newPassword: "x" })).toBe(false);
  });

  it("keeps a password exactly as typed", () => {
    expect(signInRequestSchema.parse({ email: "a@example.invalid", password: " x " }).password).toBe(" x ");
  });

  it.each(["00000", "0000000", "00000a", "０００００００", ""])("refuses %j as a sent code", (code) => {
    expect(accepts(confirmCodeRequestSchema, { challengeId: "c", code })).toBe(false);
  });

  it("accepts a backup code as well as an authenticator code", () => {
    expect(accepts(secondStepRequestSchema, { code: "000000" })).toBe(true);
    expect(accepts(secondStepRequestSchema, { code: "abcde-fghij" })).toBe(true);
  });

  it("never sends the code with its challenge", () => {
    const challenge = { challengeId: "c", destination: "+852 •••• ••00", expiresInSeconds: 600, resendInSeconds: 60 };
    expect(accepts(codeChallengeSchema, challenge)).toBe(true);
    expect(accepts(codeChallengeSchema, { ...challenge, code: "000000" })).toBe(false);
  });
});

describe("viewer", () => {
  const student = viewerOf(testUsers.student);
  const waiting = viewerOf(testUsers.unfinishedProfile);

  it.each(signInSteps)("can wait at %s", (nextStep) => {
    expect(accepts(viewerSchema, { ...waiting, nextStep })).toBe(true);
  });

  it.each([
    ["a workspace", { workspaces: ["student"] }],
    ["a permission", { permissions: ["role.grant"] }],
    ["a saved name", { displayName: "Test Student" }],
  ])("cannot have %s while a step is left", (_, change) => {
    expect(accepts(viewerSchema, { ...waiting, ...change })).toBe(false);
  });

  it("cannot be finished without a complete profile and a name", () => {
    expect(accepts(viewerSchema, student)).toBe(true);
    expect(accepts(viewerSchema, { ...student, profileComplete: false })).toBe(false);
    expect(accepts(viewerSchema, { ...student, displayName: null })).toBe(false);
  });

  it("never carries an email or phone", () => {
    expect(accepts(viewerSchema, { ...student, email: "student@example.invalid" })).toBe(false);
    expect(accepts(viewerSchema, { ...student, phone: "+85200000000" })).toBe(false);
  });

  it("is null when signed out", () => {
    expect(accepts(currentViewerResponseSchema, { viewer: null })).toBe(true);
  });
});

describe("account", () => {
  const viewer = viewerOf(testUsers.student);
  const details = { firstName: "大文", lastName: "陳", phone: "+85200000000", confirmChanges: false };

  it("lets the name order be left out at sign-in", () => {
    expect(accepts(detailsRequestSchema, details)).toBe(true);
    expect(accepts(detailsRequestSchema, { ...details, nameOrder: "lastNameFirst" })).toBe(true);
  });

  it("says that the details were saved, and never that a phone needs a code", () => {
    expect(accepts(detailsResponseSchema, { outcome: "saved", viewer })).toBe(true);
    expect(accepts(detailsResponseSchema, { outcome: "saved", viewer, phoneCodeRequired: true })).toBe(false);
  });

  it("names the fields that differ, never their saved values", () => {
    const reply = { outcome: "needsConfirmation", differentFields: ["phone"] };
    expect(accepts(detailsResponseSchema, reply)).toBe(true);
    expect(accepts(detailsResponseSchema, { ...reply, differentFields: [] })).toBe(false);
    expect(accepts(detailsResponseSchema, { ...reply, phone: "+85200000000" })).toBe(false);
  });

  it("holds one parent contact, which gives the parent nothing else", () => {
    const contact = { name: "Test Parent", phone: "+85200000000" };
    const account = {
      firstName: "大文",
      lastName: null,
      nameOrder: "lastNameFirst",
      email: "student@example.invalid",
      phone: "+85200000000",
      acceptedTerms: { ...versions, acceptedAt: now },
      marketingConsent: false,
      secondStepOn: false,
      parentContact: null,
    };
    expect(accepts(accountResponseSchema, account)).toBe(true);
    expect(accepts(accountResponseSchema, { ...account, parentContact: { ...contact, changedAt: now } })).toBe(true);
    expect(accepts(accountResponseSchema, { ...account, parentContact: contact })).toBe(false);
    expect(accepts(parentContactRequestSchema, contact)).toBe(true);
    expect(accepts(parentContactRequestSchema, { ...contact, email: "parent@example.invalid" })).toBe(false);
  });

  it("needs the language of the code sent to a new email", () => {
    expect(accepts(changeEmailRequestSchema, { email: "new@example.invalid", language: "zh-HK" })).toBe(true);
    expect(accepts(changeEmailRequestSchema, { email: "new@example.invalid" })).toBe(false);
  });

  it("shows the second step's secrets only in their own replies", () => {
    const setup = { setupKey: "MADEUPMADEUPMADE", accountLabel: "s•••@example.invalid" };
    expect(accepts(secondStepSetupResponseSchema, setup)).toBe(true);
    expect(accepts(secondStepSetupResponseSchema, { setupKey: setup.setupKey })).toBe(false);
    const reply = { backupCodes: ["abcde-fghij"], viewer };
    expect(accepts(confirmSecondStepSetupResponseSchema, reply)).toBe(true);
    expect(accepts(confirmSecondStepSetupResponseSchema, { ...reply, viewer: { ...viewer, setupKey: "x" } })).toBe(false);
  });

  it("shows no address or location for a device", () => {
    const device = { id: "d", browser: null, system: "Android", lastUsedAt: now, current: true };
    expect(accepts(deviceSchema, device)).toBe(true);
    expect(accepts(deviceSchema, { ...device, ipAddress: "192.0.2.1" })).toBe(false);
  });
});

describe("staff access", () => {
  const invitation = {
    email: "tutor@example.invalid",
    workspaces: ["tutor"],
    reason: "New tutor",
    confirmExistingAccount: false,
  };

  it("covers every signed-in workspace except Student", () => {
    expect([...staffWorkspaces, "student"].sort()).toEqual([...signedInWorkspaces].sort());
  });

  it.each([
    ["Student", { workspaces: ["student"] }],
    ["an unknown workspace", { workspaces: ["parent"] }],
    ["no workspace", { workspaces: [] }],
    ["the same workspace twice", { workspaces: ["tutor", "tutor"] }],
    ["an empty reason", { reason: " " }],
  ])("refuses an invitation with %s", (_, change) => {
    expect(accepts(inviteStaffRequestSchema, invitation)).toBe(true);
    expect(accepts(inviteStaffRequestSchema, { ...invitation, ...change })).toBe(false);
  });

  it("shows whose account it is before giving access", () => {
    expect(accepts(inviteStaffResponseSchema, { outcome: "needsConfirmation", displayName: "陳測試" })).toBe(true);
    expect(accepts(inviteStaffResponseSchema, { outcome: "needsConfirmation" })).toBe(false);
  });

  it("can remove all staff access, but never a Student workspace", () => {
    const change = { workspaces: [], version: 1, reason: "Left the school" };
    expect(accepts(setStaffWorkspacesRequestSchema, change)).toBe(true);
    expect(accepts(setStaffWorkspacesRequestSchema, { ...change, workspaces: ["student"] })).toBe(false);
    expect(accepts(setStaffWorkspacesRequestSchema, { ...change, version: undefined })).toBe(false);
  });

  it("lists staff and open invitations together", () => {
    const { email, workspaces } = invitation;
    const items = [
      { kind: "member", id: "m", displayName: null, email, workspaces, version: 1 },
      { kind: "invitation", id: "i", email, workspaces, expiresAt: now },
    ];
    expect(accepts(staffResponseSchema, { items, nextCursor: null })).toBe(true);
  });
});
