import "server-only";
import type { ColumnType, Generated } from "kysely";
import type { nameOrderSchema } from "../../contracts/identity";
import type { SignedInWorkspace } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";
import type { z } from "zod";

/** The tables, as `supabase/migrations/` creates them. Columns are `snake_case` there. */

/** Set by the database when a row is added. */
type AddedAt = ColumnType<Date, never, never>;
type NameOrder = z.infer<typeof nameOrderSchema>;

export interface SignInTables {
  "identity.users": { id: Generated<string>; email: string; emailVerified: boolean; language: Locale };
  "identity.credentials": { userId: string; accountId: string; password: string; updatedAt: Generated<Date> };
  "identity.sessions": {
    id: Generated<string>;
    userId: string;
    token: string;
    createdAt: AddedAt;
    expiresAt: ColumnType<Date, never, never>;
    lastUsedAt: Generated<Date>;
    userAgent: string | null;
    passwordConfirmedAt: Generated<Date>;
    secondStepConfirmedAt: Date | null;
    readyAt: Date | null;
  };
  "identity.registrations": {
    id: Generated<string>;
    email: string;
    passwordHash: string;
    firstName: string;
    lastName: string | null;
    nameOrder: NameOrder;
    phone: string;
    termsVersion: string;
    privacyVersion: string;
    marketingConsent: boolean;
    marketingWording: Generated<string | null>;
    marketingLanguage: Generated<Locale | null>;
    language: Locale;
    expiresAt: Date;
  };
  "identity.codes": {
    id: string;
    purpose: CodePurpose;
    registrationId: string | null;
    userId: string | null;
    destination: string;
    codeHash: string;
    tries: Generated<number>;
    requestKey: string;
    requestFingerprint: string;
    createdAt: Generated<Date>;
    expiresAt: Date;
    endedAt: Date | null;
  };
  "identity.secondSteps": {
    userId: string;
    encryptedKey: string | null;
    confirmedAt: Date | null;
    /** The driver returns a `bigint` as text. */
    lastTimeSlot: ColumnType<string, number | undefined, number>;
    pendingKey: string | null;
    pendingExpiresAt: Date | null;
  };
  "identity.backupCodes": { userId: string; codeHash: string; usedAt: Date | null };
  "identity.attempts": { key: string; hits: number; windowEndsAt: Date };
  /** The driver returns a `bigint` as text. */
  "identity.sentEmails": { id: ColumnType<string, never, never>; sentAt: Date };
}

export type CodePurpose = "registration" | "email" | "secondStep" | "newEmail" | "recovery";

/** What a person changed about their own account. The database adds the staff changes itself. */
export type AccountChange =
  | `account.${"nameChanged" | "phoneChanged" | "parentContactSaved" | "parentContactRemoved"}`
  // These need the sign-in login.
  | `account.${"emailChanged" | "passwordChanged" | "recovered" | "secondStepSet"}`;

export interface PersonTables {
  "app.profiles": {
    personId: string;
    firstName: string;
    lastName: string | null;
    nameOrder: NameOrder;
    updatedAt: Generated<Date>;
  };
  "app.phones": {
    personId: string;
    /** As the person typed it. Nobody checks that it is theirs. */
    number: string;
    updatedAt: Generated<Date>;
  };
  "app.consents": {
    id: ColumnType<string, never, never>;
    personId: string;
    kind: "terms" | "privacy" | "marketing";
    /** For a marketing choice, the name of the text that was shown. */
    version: string | null;
    /** The language of that text. Only for a marketing choice. */
    language: Generated<Locale | null>;
    given: boolean;
    recordedAt: AddedAt;
  };
  "app.parentContacts": { personId: string; name: string; phone: string; changedAt: Generated<Date> };
  /** The server can only add a record. */
  "app.auditEvents": {
    actorId: ColumnType<never, string, never>;
    action: ColumnType<never, AccountChange, never>;
    subjectId: ColumnType<never, string, never>;
    requestId: ColumnType<never, string | null, never>;
  };
  /** What an earlier invitation request answered. The staff functions of the database write it. */
  "app.staffRequests": {
    key: ColumnType<string, never, never>;
    fingerprint: ColumnType<string, never, never>;
    outcome: ColumnType<"invited" | "granted", never, never>;
  };
  /** What a publishing request made. The rest of publishing is behind the views and functions of the database. */
  "app.publishingRequests": {
    key: string;
    personId: string;
    fingerprint: string;
    recordId: string | null;
    createdAt: AddedAt;
  };
  "app.savedCourses": { personId: string; list: "wishlist" | "waitlist"; courseId: string; savedAt: AddedAt };
  "app.workspaceAccess": { personId: string; workspace: SignedInWorkspace; grantedAt: AddedAt };
}
