import "server-only";
import { randomInt } from "node:crypto";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import {
  certificateCodeSchema, type Achievements, type Certificate, type CertificateCheck, type certificatesResponseSchema, type ManagedCertificate,
  type managedCertificatesQuerySchema, type managedCertificatesResponseSchema, type revokeCertificateRequestSchema,
} from "../../contracts/certificates";
import { asVisitor } from "../database/access";
import { asSignedIn } from "../database/signed-in";
import type { PersonTables } from "../database/tables";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { displayName } from "../identity/details";
import { hasProof, type Session } from "../identity/session";
import { limitUses } from "../limits/attempts";
import { certificateChecks } from "../limits/limits";
import { once } from "../publishing/once";

type Row = Omit<Certificate, "courseTitle"> & { readonly title: Certificate["courseTitle"]; readonly issuedAt: Date };
const toCertificate = ({ id, code, holderName, title, tutorName, completedOn, issuedOn, state }: Row): Certificate => ({
  id, code, holderName, courseTitle: title, tutorName, completedOn, issuedOn, state,
});

/** Without signs that look alike. 12 of 32 signs cannot be guessed. */
const signs = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => signs[randomInt(signs.length)]).join("")).join("-");

export function listCertificates(session: Session, { cursor, limit }: { cursor?: string | undefined; limit: number }): Promise<z.infer<typeof certificatesResponseSchema>> {
  const cursors = pageCursors("certificates");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select * from app.my_certificates where ${after ? sql`(issued_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by issued_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    const { rows: available } = await sql<{ courseId: string; title: Certificate["courseTitle"] }>`
      select course_id, title from app.finished_courses() order by completed_on desc, course_id limit 100
    `.execute(transaction);
    return { ...cursors.page(rows, limit, ({ issuedAt, id }) => ({ value: issuedAt.getTime(), id }), toCertificate), available };
  });
}

/** With the name that the student has today. */
export const issueCertificate = (session: Session, courseId: string, key: string): Promise<Certificate> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "certificates.issue", key, body: courseId }, async () => {
      const profile = await transaction.selectFrom("app.profiles").select(["firstName", "lastName", "nameOrder"]).where("personId", "=", session.personId).executeTakeFirstOrThrow();
      const { rows } = await sql<{ id: string }>`select app.issue_certificate(${courseId}, ${displayName(profile, profile.nameOrder)}, ${newCode()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    const { rows } = await sql<Row>`select * from app.my_certificates where id = ${id}`.execute(transaction);
    return toCertificate(rows[0]!);
  });

/** For anyone who has the code. Every check counts, so that nobody can try many. */
export async function checkCertificate(typed: string, network: string): Promise<CertificateCheck> {
  const code = certificateCodeSchema.safeParse(typed.toUpperCase());
  const found = await limitUses(certificateChecks(network), async () => {
    if (!code.success) return null;
    const { rows } = await asVisitor((database) => sql<{ found: CertificateCheck | null }>`select app.check_certificate(${code.data}) as found`.execute(database));
    return rows[0]!.found;
  });
  if (!found) throw new ApiError("NOT_FOUND");
  return found;
}

export const listAchievements = (session: Session): Promise<Achievements> =>
  asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Achievements>`select app.my_achievements() as items`.execute(transaction);
    return rows[0]!;
  });

// ---- Staff ----

type ManagedRow = Row & Pick<ManagedCertificate, "version" | "learnerId" | "revokedReason" | "canRevoke">;
const toManaged = (row: ManagedRow): ManagedCertificate => ({
  ...toCertificate(row), version: row.version, learnerId: row.learnerId, revokedReason: row.revokedReason, canRevoke: row.canRevoke,
});

export function listManagedCertificates(session: Session, { q, state, cursor, limit }: z.infer<typeof managedCertificatesQuerySchema>): Promise<z.infer<typeof managedCertificatesResponseSchema>> {
  const cursors = pageCursors("managedCertificates", q, state);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<ManagedRow>`
      select * from app.managed_certificates
      where ${q === undefined ? sql`true` : sql`words like '%' || app.search_words(${q}) || '%'`} and ${state === undefined ? sql`true` : sql`state = ${state}`}
        and ${after ? sql`(issued_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by issued_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ issuedAt, id }) => ({ value: issuedAt.getTime(), id }), toManaged);
  });
}

async function findManaged(transaction: Transaction<PersonTables>, id: string): Promise<ManagedCertificate> {
  const { rows } = await sql<ManagedRow>`select * from app.managed_certificates where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toManaged(rows[0]);
}

export const revokeCertificate = (session: Session, id: string, { version, reason }: z.infer<typeof revokeCertificateRequestSchema>, key: string): Promise<ManagedCertificate> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "certificates.revoke", key, body: [id, version, reason] }, async () => {
      await sql`select app.revoke_certificate(${id}, ${version}, ${reason}, ${hasProof(session)}, ${requestId()})`.execute(transaction);
      return id;
    });
    return findManaged(transaction, id);
  });
