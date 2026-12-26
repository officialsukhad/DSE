import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type { Coupon, CouponSettings, couponsQuerySchema, couponsResponseSchema, saveCouponRequestSchema } from "../../contracts/commerce-staff";
import { asSignedIn } from "../database/signed-in";
import type { PersonTables } from "../database/tables";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { once } from "../publishing/once";

type CouponRow = Omit<Coupon, "discount" | "startsAt" | "endsAt"> & {
  readonly percent: number | null;
  readonly amountCents: number | null;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly createdAt: Date;
};

const toCoupon = (row: CouponRow): Coupon => ({
  id: row.id,
  version: row.version,
  state: row.state,
  usedCount: row.usedCount,
  codeFixed: row.codeFixed,
  code: row.code,
  name: row.name,
  discount: row.percent === null ? { kind: "amount", amountCents: row.amountCents! } : { kind: "percent", percent: row.percent },
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  maximumUses: row.maximumUses,
  maximumUsesEach: row.maximumUsesEach,
  courseIds: row.courseIds,
  worksOnBundles: row.worksOnBundles,
  isPaused: row.isPaused,
});

/** Newest first, for whoever may manage them. */
export function listCoupons(
  session: Session,
  { cursor, limit, state }: z.infer<typeof couponsQuerySchema>,
): Promise<z.infer<typeof couponsResponseSchema>> {
  const cursors = pageCursors("coupons", state);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<CouponRow>`
      select * from app.managed_coupons
      where ${state ? sql`state = ${state}` : sql`true`}
        and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toCoupon);
  });
}

export const createCoupon = (session: Session, settings: CouponSettings, key: string): Promise<Coupon> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "coupons.create", key, body: settings }, () =>
      save(transaction, session, null, null, settings),
    );
    return findCoupon(transaction, id);
  });

/** Orders already made keep their price. The version makes sure that a repeat changes nothing twice. */
export const saveCoupon = (session: Session, id: string, { version, ...settings }: z.infer<typeof saveCouponRequestSchema>): Promise<Coupon> =>
  asSignedIn(session, async (transaction) => findCoupon(transaction, await save(transaction, session, id, version, settings)));

async function save(
  transaction: Transaction<PersonTables>,
  session: Session,
  id: string | null,
  version: number | null,
  settings: CouponSettings,
): Promise<string> {
  const { rows } = await sql<{ id: string }>`
    select app.save_coupon(${id}, ${version}, ${JSON.stringify(settings)}::jsonb, ${hasProof(session)}, ${requestId()}) as id
  `.execute(transaction);
  return rows[0]!.id;
}

async function findCoupon(transaction: Transaction<PersonTables>, id: string): Promise<Coupon> {
  const { rows } = await sql<CouponRow>`select * from app.managed_coupons where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toCoupon(rows[0]);
}
