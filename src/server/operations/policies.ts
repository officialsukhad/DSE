import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import { policyChangesResponseSchema, type announcePolicyRequestSchema } from "../../contracts/requests";
import type { Locale } from "../../i18n/locales";
import { cached } from "../cache/cached";
import { asVisitor } from "../database/access";
import { asSignedIn } from "../database/signed-in";
import { afterReply } from "../http/after-reply";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { wakeJobs } from "../jobs/run";
import { mostFor } from "../limits/emails";
import { once } from "../publishing/once";

/** Policies that will change, and the one notice of it that everyone gets. */

type Changes = z.infer<typeof policyChangesResponseSchema>;
type Change = Changes["items"][number];

export const policyChanges = cached("policyChanges", policyChangesResponseSchema, async (locale: Locale): Promise<Changes> => {
  const { rows } = await asVisitor((database) =>
    sql<Omit<Change, "announcedAt" | "startsAt"> & { announcedAt: Date; startsAt: Date }>`
      select key, title ->> ${locale}::text as title, summary ->> ${locale}::text as summary, announced_at, starts_at from app.policy_changes order by starts_at, key
    `.execute(database),
  );
  return { items: rows.map(({ key, title, summary, announcedAt, startsAt }) => ({ key, title, summary, announcedAt: announcedAt.toISOString(), startsAt: startsAt.toISOString() })) };
});

/** Everyone gets it once. The emails go out over as many days as the daily limit needs. */
export async function announcePolicy(session: Session, body: z.infer<typeof announcePolicyRequestSchema>, key: string): Promise<void> {
  await asSignedIn(session, (transaction) =>
    once(transaction, { personId: session.personId, kind: "policies.announce", key, body }, async () => {
      const { rows } = await sql<{ id: string }>`
        select app.announce_policy(${body.itemId}, ${body.version}, ${JSON.stringify(body.summary)}::jsonb, ${mostFor("many")}, ${hasProof(session)}, ${requestId()}) as id
      `.execute(transaction);
      return rows[0]!.id;
    }),
  );
  afterReply("jobs.failed", wakeJobs);
}
