import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import { siteMenusSchema, type addSiteMediaRequestSchema, type managedMenusSchema, type saveSiteMediaRequestSchema, type SiteMedia, type siteMediaQuerySchema, type siteMediaResponseSchema, type SiteMenus } from "../../contracts/operations";
import { cached } from "../cache/cached";
import { asVisitor } from "../database/access";
import { asSignedIn } from "../database/signed-in";
import { contentResponse, readFile, readWhole } from "../files/files";
import { cleanPicture } from "../files/picture";
import { fileStorage } from "../files/storage";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";

/** Pictures that staff choose for the public site, and the links of its menus. */

type Database = Parameters<Parameters<typeof asSignedIn>[1]>[0];
type Row = Omit<SiteMedia, "url">;

/** It never changes, because a picture is never replaced by another. */
export const pictureAddress = (id: string): string => `/api/v1/site-media/${id}/picture`;

const columns = sql`id, version, file_id, width, height, description, credit, used_in, archived`;
const toMedia = (row: Row): SiteMedia => ({
  id: row.id,
  version: row.version,
  fileId: row.fileId,
  url: pictureAddress(row.id),
  width: row.width,
  height: row.height,
  description: row.description,
  credit: row.credit,
  usedIn: row.usedIn,
  archived: row.archived,
});

async function findOne(transaction: Database, id: string): Promise<SiteMedia> {
  const { rows } = await sql<Row>`select ${columns} from app.managed_media where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toMedia(rows[0]);
}

export function listMedia(session: Session, { q, archived, cursor, limit }: z.infer<typeof siteMediaQuerySchema>): Promise<z.infer<typeof siteMediaResponseSchema>> {
  const cursors = pageCursors("siteMedia", q, archived);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row & { readonly createdAt: Date }>`
      select ${columns}, created_at from app.managed_media
      where archived = ${archived} and ${q ? sql`position(app.folded(${q}) in app.folded(concat_ws(' ', description ->> 'en', description ->> 'zh-HK', credit))) > 0` : sql`true`}
        and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toMedia);
  });
}

/** The size is read from the picture itself. */
export async function addMedia(session: Session, body: z.infer<typeof addSiteMediaRequestSchema>, key: string): Promise<SiteMedia> {
  const size = await sizeOf(session, body.fileId);
  return asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "siteMedia.add", key, body }, async () => {
      const { rows } = await sql<{ id: string }>`
        select app.add_media(${body.fileId}, ${size.width}, ${size.height}, ${JSON.stringify(body.description)}::jsonb, ${body.credit}, ${requestId()}) as id
      `.execute(transaction);
      return rows[0]!.id;
    });
    return findOne(transaction, id);
  });
}

async function sizeOf(session: Session, fileId: string) {
  const wrong = () => new ApiError("VALIDATION_FAILED", { fields: [{ path: "fileId", code: "INVALID_FORMAT" }] });
  const file = await readFile(session, fileId).catch((error: unknown) => {
    throw error instanceof ApiError && error.code === "NOT_FOUND" ? wrong() : error;
  });
  if (file.purpose !== "sitePicture" || file.state !== "ready") throw wrong();
  const size = cleanPicture(Buffer.from(await readWhole(session, fileId)), file.type);
  if (!size) throw wrong();
  return size;
}

export const saveMedia = (session: Session, id: string, { version, description, credit, archived }: z.infer<typeof saveSiteMediaRequestSchema>): Promise<SiteMedia> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_media(${id}, ${version}, ${JSON.stringify(description)}::jsonb, ${credit}, ${archived}, ${requestId()})`.execute(transaction);
    return findOne(transaction, id);
  });

/** The picture itself: for anyone while something public shows it, and for the staff who choose pictures. */
export async function readPicture(session: Session | null, id: string, request: Request): Promise<Response> {
  type Found = { readonly place: string; readonly type: string; readonly bytes: number; readonly isPublic: boolean };
  const query = sql<{ found: Found | null }>`select app.site_picture(${id}) as found`;
  const { rows } = await (session ? asSignedIn(session, (transaction) => query.execute(transaction)) : asVisitor((database) => query.execute(database)));
  const found = rows[0]?.found;
  if (!found) throw new ApiError("NOT_FOUND");
  const storage = fileStorage();
  if (!storage) throw new ApiError("FEATURE_UNAVAILABLE");
  const headers = new Headers({
    "Content-Type": found.type,
    "Content-Disposition": "inline",
    // Short, because it stops being public when its campaign ends.
    "Cache-Control": found.isPublic ? "public, max-age=3600" : "private, no-store",
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  return contentResponse(storage, `kept/${found.place}`, found.bytes, headers, request);
}

// ---- Menus ----

/** Without the entries whose page is not public now. */
export const readMenus = cached("siteMenus", siteMenusSchema, async (): Promise<SiteMenus> => {
  const { rows } = await asVisitor((database) => sql<SiteMenus>`select header, footer from app.public_menus`.execute(database));
  return rows[0]!;
});

const findMenus = async (transaction: Database): Promise<z.infer<typeof managedMenusSchema>> => {
  const { rows } = await sql<z.infer<typeof managedMenusSchema>>`select version, header, footer from app.managed_menus`.execute(transaction);
  return rows[0]!;
};
export const readManagedMenus = (session: Session) => asSignedIn(session, findMenus);

export const saveMenus = (session: Session, { version, header, footer }: z.infer<typeof managedMenusSchema>) =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_menus(${version}, ${JSON.stringify(header)}::jsonb, ${JSON.stringify(footer)}::jsonb, ${requestId()})`.execute(transaction);
    return findMenus(transaction);
  });
