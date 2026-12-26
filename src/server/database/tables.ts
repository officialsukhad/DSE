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
    detailsConfirmedAt: Date | null;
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
}

export type CodePurpose = "registration" | "email" | "phone" | "secondStep" | "newEmail" | "recovery";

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
    verifiedNumber: string | null;
    verifiedAt: Date | null;
    pendingNumber: string | null;
    updatedAt: Generated<Date>;
  };
  "app.consents": {
    id: ColumnType<string, never, never>;
    personId: string;
    kind: "terms" | "privacy" | "marketing";
    version: string | null;
    given: boolean;
    recordedAt: AddedAt;
  };
  "app.parentContacts": { personId: string; name: string; phone: string; changedAt: Generated<Date> };
  "app.workspaceAccess": { personId: string; workspace: SignedInWorkspace; grantedAt: AddedAt };
}
