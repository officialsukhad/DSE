import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type { Mistake, mistakesQuerySchema, mistakesResponseSchema, saveMistakeRequestSchema } from "../../contracts/assessment";
import type { Locale } from "../../i18n/locales";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";
import { endAttempts } from "./attempts";

/** The Mistake Book: each part that went wrong, once, with every later try. */
async function showMistakes(transaction: Transaction<PersonTables>, ids: readonly string[], locale: Locale): Promise<Map<string, Mistake>> {
  const { rows } = await sql<{ id: string; mistake: Mistake }>`select * from app.show_mistakes(${ids}::uuid[], ${locale})`.execute(transaction);
  return new Map(rows.map(({ id, mistake }) => [id, mistake]));
}

/** The newest first. */
export async function listMistakes(
  session: Session,
  { locale, subject, topic, reason, resolved, cursor, limit }: z.infer<typeof mistakesQuerySchema>,
): Promise<z.infer<typeof mistakesResponseSchema>> {
  const cursors = pageCursors("mistakes", subject, topic, reason, resolved);
  const after = cursors.read(cursor);
  const conditions = [sql`is_resolved = ${resolved}`];
  if (subject) conditions.push(sql`subject = ${subject}`);
  if (topic) conditions.push(sql`topic = ${topic}`);
  if (reason) conditions.push(sql`reason = ${reason}`);
  if (after) conditions.push(sql`(wrong_at, id) < (${new Date(after.value)}, ${after.id})`);
  await endAttempts(session);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ id: string; wrongAt: Date }>`
      select id, wrong_at from app.open_mistakes() where ${sql.join(conditions, sql` and `)} order by wrong_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    const shown = await showMistakes(transaction, rows.slice(0, limit).map(({ id }) => id), locale);
    return cursors.page(rows, limit, ({ wrongAt, id }) => ({ value: wrongAt.getTime(), id }), ({ id }) => shown.get(id)!);
  });
}

export const saveMistake = (
  session: Session,
  id: string,
  { version, reason, note, isResolved }: z.infer<typeof saveMistakeRequestSchema>,
  locale: Locale,
): Promise<Mistake> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_mistake(${id}, ${version}, ${reason}, ${note}, ${isResolved})`.execute(transaction);
    const mistake = (await showMistakes(transaction, [id], locale)).get(id);
    if (!mistake) throw new ApiError("NOT_FOUND");
    return mistake;
  });
