import "server-only";
import { sql, type Transaction } from "kysely";
import { z } from "zod";
import { pageQuerySchema } from "../../contracts/api";
import { lineSchema } from "../../contracts/catalogue";
import type {
  checkProgrammeRequestSchema, Comparison, comparisonRequestSchema, dataReleaseSchema, JupasPlan, ManagedProgramme, managedProgrammesResponseSchema, Programme,
  programmesQuerySchema, programmesResponseSchema, saveJupasPlanRequestSchema,
} from "../../contracts/jupas";
import type { Locale } from "../../i18n/locales";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";
import { compare, type Grade } from "./score";

type Content = Omit<ManagedProgramme, "code" | "revision">;
interface Row {
  readonly code: string;
  readonly content: Content;
  readonly place: number;
  readonly isSaved: boolean;
}
type Release = z.infer<typeof dataReleaseSchema>;

/** The place of a programme in a list is its number, so a cursor needs no identifier. */
const noId = "00000000-0000-4000-8000-000000000000";
const inWords = (q: string | undefined) => (q === undefined ? sql`true` : sql`words like '%' || app.search_words(${q}) || '%'`);
const named = ({ title, institution }: Content, locale: Locale) => ({ title: title[locale] || title.en, institution: institution[locale] || institution.en });

async function findRelease(transaction: Transaction<PersonTables>): Promise<Release | null> {
  const { rows } = await sql<Omit<Release, "publishedAt"> & { publishedAt: Date }>`
    select year, number, published_at from app.published_releases where id = (select app.shown_jupas_release())
  `.execute(transaction);
  return rows[0] ? { year: rows[0].year, number: rows[0].number, publishedAt: rows[0].publishedAt.toISOString() } : null;
}

export function listProgrammes(session: Session, query: z.infer<typeof programmesQuerySchema>): Promise<z.infer<typeof programmesResponseSchema>> {
  const { locale, q, institution, area, saved, cursor, limit } = query;
  const cursors = pageCursors("programmes", locale, q, institution, area, saved);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select code, content, place, is_saved from app.published_programmes
      where ${inWords(q)} and ${institution === undefined ? sql`true` : sql`content -> 'institution' ->> ${locale} = ${institution}`}
        and ${area === undefined ? sql`true` : sql`content ->> 'area' = ${area}`} and ${saved ? sql`is_saved` : sql`true`}
        and place > ${after?.value ?? -1}
      order by place limit ${limit + 1}
    `.execute(transaction);
    const { rows: institutions } = await sql<{ name: string }>`
      select distinct content -> 'institution' ->> ${locale} as name from app.published_programmes where content -> 'institution' ->> ${locale} <> '' order by name limit 30
    `.execute(transaction);
    return {
      ...cursors.page(rows, limit, ({ place }) => ({ value: place, id: noId }), ({ code, content, isSaved }) => ({ ...named(content, locale), code, area: content.area, isSaved })),
      data: await findRelease(transaction),
      institutions: institutions.map(({ name }) => name),
    };
  });
}

export const readProgramme = (session: Session, code: string, locale: Locale): Promise<Programme> =>
  asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`select * from app.published_programmes where code = ${code}`.execute(transaction);
    const data = await findRelease(transaction);
    if (!rows[0] || !data) throw new ApiError("NOT_FOUND");
    return { ...rows[0].content, ...named(rows[0].content, locale), code, isSaved: rows[0].isSaved, data };
  });

async function findPlan(transaction: Transaction<PersonTables>): Promise<JupasPlan> {
  const { rows } = await sql<JupasPlan>`select * from app.my_jupas_plan`.execute(transaction);
  return rows[0] ?? { version: 0, scenarios: [], choices: [], checklist: [] };
}
export const readJupasPlan = (session: Session): Promise<JupasPlan> => asSignedIn(session, findPlan);
export const saveJupasPlan = (session: Session, { version, scenarios, choices, checklist }: z.infer<typeof saveJupasPlanRequestSchema>): Promise<JupasPlan> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_jupas_plan(${version}, ${JSON.stringify(scenarios)}::jsonb, ${choices}::text[], ${checklist}::text[])`.execute(transaction);
    return findPlan(transaction);
  });

/** Saves nothing. */
export const compareProgrammes = (session: Session, { grades, codes }: z.infer<typeof comparisonRequestSchema>, locale: Locale): Promise<Comparison> =>
  asSignedIn(session, async (transaction) => {
    checkGrades(grades);
    const data = await findRelease(transaction);
    if (!data) throw new ApiError("NOT_FOUND");
    const { rows } = await sql<Row>`select * from app.published_programmes where code = any (${codes})`.execute(transaction);
    return {
      data,
      items: codes.flatMap((code) => rows.find((row) => row.code === code) ?? []).map(({ code, content }) => toItem(code, content, grades, locale)),
      notFound: codes.filter((code) => !rows.some((row) => row.code === code)),
    };
  });

const toItem = (code: string, content: Content, grades: readonly Grade[], locale: Locale): Comparison["items"][number] => ({
  code, ...named(content, locale), ...compare(content, grades), earlierScores: content.earlierScores, source: content.source,
});

/** Nobody has two results in one subject. Applied Learning and other languages can be several. */
function checkGrades(grades: readonly Grade[]): void {
  const counted = grades.map(({ subject, level }) => (level === null ? null : subject));
  const repeated = counted.findIndex((subject, i) => subject !== null && counted.indexOf(subject) !== i);
  if (repeated >= 0) throw new ApiError("VALIDATION_FAILED", { fields: [{ path: `grades.${repeated}.subject`, code: "INVALID_FORMAT" }] });
}

// ---- Staff ----

type ManagedRow = Row & { readonly revision: number };
const toManaged = ({ code, revision, content }: ManagedRow): ManagedProgramme => ({ ...content, code, revision });

async function requireRelease(transaction: Transaction<PersonTables>, id: string): Promise<void> {
  const { rows } = await sql`select from app.managed_releases where id = ${id} and kind = 'jupas'`.execute(transaction);
  if (rows.length === 0) throw new ApiError("NOT_FOUND");
}

export const managedProgrammesQuerySchema = pageQuerySchema.extend({ q: lineSchema(100).min(1).optional() });
export function listManagedProgrammes(
  session: Session, releaseId: string, { q, cursor, limit }: z.infer<typeof managedProgrammesQuerySchema>,
): Promise<z.infer<typeof managedProgrammesResponseSchema>> {
  const cursors = pageCursors("managedProgrammes", releaseId, q);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    await requireRelease(transaction, releaseId);
    const { rows } = await sql<ManagedRow>`
      select * from app.managed_programmes where release_id = ${releaseId} and ${inWords(q)} and place > ${after?.value ?? -1} order by place limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ place }) => ({ value: place, id: noId }), toManaged);
  });
}

async function findManaged(transaction: Transaction<PersonTables>, releaseId: string, code: string): Promise<ManagedRow> {
  const { rows } = await sql<ManagedRow>`select * from app.managed_programmes where release_id = ${releaseId} and code = ${code}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return rows[0];
}

export function saveProgramme(session: Session, releaseId: string, address: string, { code, revision, ...content }: ManagedProgramme): Promise<ManagedProgramme> {
  if (code !== address) throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "code", code: "INVALID_FORMAT" }] });
  return asSignedIn(session, async (transaction) => {
    await sql`select app.save_programme(${releaseId}, ${code}, ${revision}, ${JSON.stringify(content)}::jsonb)`.execute(transaction);
    return toManaged(await findManaged(transaction, releaseId, code));
  });
}

export const removeProgrammeQuerySchema = z.object({ revision: z.coerce.number().int().positive() });
export const removeProgramme = (session: Session, releaseId: string, code: string, revision: number): Promise<void> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.remove_programme(${releaseId}, ${code}, ${revision})`.execute(transaction);
  });

/** Tries a programme with typed grades before it is published. The reply is one item of a comparison. */
export const checkProgramme = (session: Session, releaseId: string, { code, grades }: z.infer<typeof checkProgrammeRequestSchema>, locale: Locale): Promise<Comparison["items"][number]> =>
  asSignedIn(session, async (transaction) => {
    checkGrades(grades);
    await requireRelease(transaction, releaseId);
    return toItem(code, (await findManaged(transaction, releaseId, code)).content, grades, locale);
  });
