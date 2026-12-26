import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import { subjectKeySchema } from "../../contracts/catalogue";
import type { ManagedSubject, managedSubjectsResponseSchema, saveSubjectRequestSchema } from "../../contracts/publishing";
import { ApiError } from "../http/api-error";
import { requestId } from "../http/request-id";
import type { Session } from "../identity/session";
import { asStaff, type PublishingTransaction } from "./as-staff";

interface Row extends Omit<ManagedSubject, "name" | "order"> {
  readonly nameEn: string;
  readonly nameZh: string;
  readonly sortOrder: number;
}

async function read(transaction: PublishingTransaction, key: string | null): Promise<ManagedSubject[]> {
  const { rows } = await sql<Row>`
    select * from app.managed_subjects where ${key}::text is null or key = ${key} order by sort_order, key
  `.execute(transaction);
  return rows.map(({ nameEn, nameZh, sortOrder, ...subject }) => ({
    ...subject,
    name: { en: nameEn, "zh-HK": nameZh },
    order: sortOrder,
  }));
}

export async function listSubjects(session: Session): Promise<z.infer<typeof managedSubjectsResponseSchema>> {
  return { items: await asStaff(session, (transaction) => read(transaction, null)) };
}

export function saveSubject(
  session: Session,
  key: string,
  { version, name, resultLevels, levelsReviewed, hidden, order }: z.infer<typeof saveSubjectRequestSchema>,
): Promise<ManagedSubject> {
  if (!subjectKeySchema.safeParse(key).success) throw new ApiError("NOT_FOUND");
  return asStaff(session, async (transaction) => {
    await sql`
      select app.save_subject(
        ${key}, ${version}, ${name.en}, ${name["zh-HK"]}, ${resultLevels}::text[], ${levelsReviewed}, ${hidden}, ${order}, ${requestId()}
      )
    `.execute(transaction);
    const [subject] = await read(transaction, key);
    if (!subject) throw new ApiError("NOT_FOUND");
    return subject;
  });
}
