import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type { answerFormerPurchaseRequestSchema, FormerPurchase, formerPurchasesResponseSchema } from "../../contracts/migration";
import { asSignedIn } from "../database/signed-in";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";

/** Courses of the former shop that wait for a student. It never says who paid, or how much. */

type Row = Omit<FormerPurchase, "answerBy"> & { readonly answerBy: Date | null; readonly askedAt: Date };
const columns = sql`id, version, state, courses, answer_by, asked_at`;
const toPurchase = ({ id, version, state, courses, answerBy }: Row): FormerPurchase => ({ id, version, state, courses, answerBy: answerBy?.toISOString() ?? null });

/** Newest first. */
export function listFormerPurchases(session: Session, { cursor, limit }: z.infer<typeof pageQuerySchema>): Promise<z.infer<typeof formerPurchasesResponseSchema>> {
  const cursors = pageCursors("formerPurchases");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select ${columns} from app.my_former_purchases where ${after ? sql`(asked_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by asked_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ askedAt, id }) => ({ value: askedAt.getTime(), id }), toPurchase);
  });
}

export const answerFormerPurchase = (session: Session, id: string, body: z.infer<typeof answerFormerPurchaseRequestSchema>, key: string): Promise<FormerPurchase> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "formerPurchases.answer", key, body: { id, ...body } }, async () => {
      await sql`select app.answer_former_purchase(${id}, ${body.version}, ${body.answer === "accept"}, ${requestId()})`.execute(transaction);
      return id;
    });
    const { rows } = await sql<Row>`select ${columns} from app.my_former_purchases where id = ${id}`.execute(transaction);
    return toPurchase(rows[0]!);
  });
