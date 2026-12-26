import "server-only";
import { sql, type QueryExecutorProvider } from "kysely";
import type { z } from "zod";
import type { legalVersionsSchema } from "../../contracts/identity";
import { signInDatabase } from "../database/access";
import { readEnv } from "../env";
import { canSendMessages } from "../messages/messages";

export type Terms = z.infer<typeof legalVersionsSchema>;

/** The version to accept while a page is not published, so that the first Super admin can sign in and publish it. */
const draftVersion = "draft-2026-12-26";

/**
 * The versions to accept now: the numbers of the published pages. Read from the database for every check, never from
 * a cached copy. If it cannot be read this throws, because that must never look like "not published".
 */
export async function currentTerms(database: QueryExecutorProvider = signInDatabase()): Promise<Terms> {
  const { rows } = await sql<{ terms: number | null; privacy: number | null }>`
    select terms, privacy from app.current_terms()
  `.execute(database);
  const { terms, privacy } = rows[0]!;
  return { terms: terms?.toString() ?? draftVersion, privacy: privacy?.toString() ?? draftVersion };
}

export function isSameTerms(one: Terms, other: Terms): boolean {
  return one.terms === other.terms && one.privacy === other.privacy;
}

export function hasAccepted(consents: readonly { kind: string; version: string | null }[], terms: Terms): boolean {
  return (["terms", "privacy"] as const).every((kind) =>
    consents.some((consent) => consent.kind === kind && consent.version === terms[kind]),
  );
}

/** Both need a code that reaches the person. */
export function isRecoveryOpen(): boolean {
  return Boolean(readEnv(process.env).AUTH_DATABASE_URL) && canSendMessages();
}

/** In production, people register only once both texts are published and the setting is on. */
export function isRegistrationOpen(terms: Terms): boolean {
  const { APP_ENV, REGISTRATION_OPEN } = readEnv(process.env);
  const isPublished = terms.terms !== draftVersion && terms.privacy !== draftVersion;
  return isRecoveryOpen() && (APP_ENV !== "production" || (isPublished && REGISTRATION_OPEN === true));
}
