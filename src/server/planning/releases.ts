import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type {
  createReleaseRequestSchema, ExamDates, examDatesQuerySchema, ExamRelease, examReleasesResponseSchema, releaseActionRequestSchema, releasesQuerySchema, saveExamReleaseRequestSchema,
} from "../../contracts/planner";
import type { JupasRelease, jupasReleasesResponseSchema, saveJupasReleaseRequestSchema } from "../../contracts/jupas";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";

/** Reviewed data from official sources: examination dates and JUPAS programmes. One person enters a release, and another publishes it. */

export const listExamDates = (session: Session, { year, locale }: z.infer<typeof examDatesQuerySchema>): Promise<ExamDates> =>
  asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Pick<ExamRelease, "source" | "items">>`
      select source, items from app.published_releases where kind = 'examDates' and year = ${year}
    `.execute(transaction);
    const found = rows[0];
    if (!found) return { year, source: null, items: [] };
    const items = found.items.map(({ title, ...date }) => ({ ...date, title: title[locale] || title.en || title["zh-HK"] }));
    return { year, source: found.source, items: items.sort((one, other) => order(one).localeCompare(order(other))) };
  });
const order = ({ day, startsAt }: { readonly day: string; readonly startsAt: string | null }) => `${day} ${startsAt ?? "~"}`;

type Kind = "examDates" | "jupas";
type Row = Omit<ExamRelease, "updatedAt"> & { readonly updatedAt: Date; readonly createdAt: Date };
const toShape = ({ id, version, year, number, state, source, note, updatedAt, canEdit, actions }: Row) => ({
  id, version, year, number, state, source, note, updatedAt: updatedAt.toISOString(), canEdit, actions,
});

function list<Item>(session: Session, kind: Kind, { year, cursor, limit }: z.infer<typeof releasesQuerySchema>, toItem: (row: Row, transaction: Transaction<PersonTables>) => Promise<Item>) {
  const cursors = pageCursors("releases", kind, year);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select * from app.managed_releases where kind = ${kind} and ${year === undefined ? sql`true` : sql`year = ${year}`}
        and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    const page = cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), (row) => row);
    const items: Item[] = [];
    for (const row of page.items) items.push(await toItem(row, transaction));
    return { items, nextCursor: page.nextCursor };
  });
}

async function findRow(transaction: Transaction<PersonTables>, kind: Kind, id: string): Promise<Row> {
  const { rows } = await sql<Row>`select * from app.managed_releases where id = ${id} and kind = ${kind}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return rows[0];
}

const findExamRelease = async (transaction: Transaction<PersonTables>, id: string): Promise<ExamRelease> => {
  const row = await findRow(transaction, "examDates", id);
  return { ...toShape(row), items: row.items };
};
async function countProgrammes(transaction: Transaction<PersonTables>, row: Row): Promise<JupasRelease> {
  const { rows } = await sql<{ count: number }>`select count(*)::integer as count from app.managed_programmes where release_id = ${row.id}`.execute(transaction);
  return { ...toShape(row), programmes: rows[0]!.count };
}
const findJupasRelease = async (transaction: Transaction<PersonTables>, id: string): Promise<JupasRelease> => countProgrammes(transaction, await findRow(transaction, "jupas", id));

const create = (transaction: Transaction<PersonTables>, session: Session, kind: Kind, body: z.infer<typeof createReleaseRequestSchema>, key: string) =>
  once(transaction, { personId: session.personId, kind: `releases.${kind}`, key, body }, async () => {
    const { rows } = await sql<{ id: string }>`select app.create_release(${kind}, ${body.year}, ${requestId()}) as id`.execute(transaction);
    return rows[0]!.id;
  });
const act = (transaction: Transaction<PersonTables>, session: Session, kind: Kind, id: string, body: z.infer<typeof releaseActionRequestSchema>, key: string) =>
  once(transaction, { personId: session.personId, kind: `releaseActions.${kind}`, key, body: [id, body] }, async () => {
    await sql`select app.act_on_release(${kind}, ${id}, ${body.version}, ${body.action}, ${body.note}, ${requestId()})`.execute(transaction);
    return id;
  });

export const listExamReleases = (session: Session, query: z.infer<typeof releasesQuerySchema>): Promise<z.infer<typeof examReleasesResponseSchema>> =>
  list(session, "examDates", query, (row) => Promise.resolve(toShape(row)));
export const readExamRelease = (session: Session, id: string): Promise<ExamRelease> => asSignedIn(session, (transaction) => findExamRelease(transaction, id));
export const createExamRelease = (session: Session, body: z.infer<typeof createReleaseRequestSchema>, key: string): Promise<ExamRelease> =>
  asSignedIn(session, async (transaction) => findExamRelease(transaction, await create(transaction, session, "examDates", body, key)));
export const saveExamRelease = (session: Session, id: string, { version, source, items }: z.infer<typeof saveExamReleaseRequestSchema>): Promise<ExamRelease> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_release('examDates', ${id}, ${version}, ${JSON.stringify(source)}::jsonb, ${JSON.stringify(items)}::jsonb)`.execute(transaction);
    return findExamRelease(transaction, id);
  });
export const actOnExamRelease = (session: Session, id: string, body: z.infer<typeof releaseActionRequestSchema>, key: string): Promise<ExamRelease> =>
  asSignedIn(session, async (transaction) => findExamRelease(transaction, await act(transaction, session, "examDates", id, body, key)));

export const listJupasReleases = (session: Session, query: z.infer<typeof releasesQuerySchema>): Promise<z.infer<typeof jupasReleasesResponseSchema>> =>
  list(session, "jupas", query, (row, transaction) => countProgrammes(transaction, row));
export const readJupasRelease = (session: Session, id: string): Promise<JupasRelease> => asSignedIn(session, (transaction) => findJupasRelease(transaction, id));
export const createJupasRelease = (session: Session, body: z.infer<typeof createReleaseRequestSchema>, key: string): Promise<JupasRelease> =>
  asSignedIn(session, async (transaction) => findJupasRelease(transaction, await create(transaction, session, "jupas", body, key)));
export const saveJupasRelease = (session: Session, id: string, { version, source }: z.infer<typeof saveJupasReleaseRequestSchema>): Promise<JupasRelease> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_release('jupas', ${id}, ${version}, ${JSON.stringify(source)}::jsonb, null)`.execute(transaction);
    return findJupasRelease(transaction, id);
  });
export const actOnJupasRelease = (session: Session, id: string, body: z.infer<typeof releaseActionRequestSchema>, key: string): Promise<JupasRelease> =>
  asSignedIn(session, async (transaction) => findJupasRelease(transaction, await act(transaction, session, "jupas", id, body, key)));
