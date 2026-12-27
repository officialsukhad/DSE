import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type {
  Banner, bannerEventRequestSchema, bannersQuerySchema, bannersResponseSchema, Campaign, campaignActionRequestSchema, campaignsQuerySchema, campaignsResponseSchema, createBannerRequestSchema,
  createCampaignRequestSchema, ManagedBanner, managedBannersQuerySchema, managedBannersResponseSchema, saveBannerRequestSchema, saveCampaignRequestSchema,
} from "../../contracts/campaigns";
import type { Locale } from "../../i18n/locales";
import { asVisitor } from "../database/access";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import type { Session } from "../identity/session";
import { pictureAddress } from "../operations/media";
import { once } from "../publishing/once";
import { newShowId, serialOf } from "./show-id";

/** Campaigns and their banners. The database decides who sees which, and counts them. */

type Database = Parameters<Parameters<typeof asSignedIn>[1]>[0];

// ---- Campaigns ----

type CampaignRow = Omit<Campaign, "startsAt" | "endsAt"> & { readonly startsAt: Date | null; readonly endsAt: Date | null };
const campaignColumns = sql`id, version, name, state, starts_at, ends_at, audience, shows_per_day, coupon_id, banners, shown, pressed, orders, revenue_cents, actions`;
const toCampaign = (row: CampaignRow): Campaign => ({
  id: row.id,
  version: row.version,
  name: row.name,
  state: row.state,
  startsAt: row.startsAt?.toISOString() ?? null,
  endsAt: row.endsAt?.toISOString() ?? null,
  audience: row.audience,
  showsPerDay: row.showsPerDay,
  couponId: row.couponId,
  banners: row.banners,
  shown: row.shown,
  pressed: row.pressed,
  orders: row.orders,
  revenueCents: row.revenueCents,
  actions: row.actions,
});

async function findCampaign(transaction: Database, id: string): Promise<Campaign> {
  const { rows } = await sql<CampaignRow>`select ${campaignColumns} from app.managed_campaigns where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toCampaign(rows[0]);
}

export const readCampaign = (session: Session, id: string): Promise<Campaign> => asSignedIn(session, (transaction) => findCampaign(transaction, id));

export function listCampaigns(session: Session, { state, cursor, limit }: z.infer<typeof campaignsQuerySchema>): Promise<z.infer<typeof campaignsResponseSchema>> {
  const cursors = pageCursors("campaigns", state);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<CampaignRow & { readonly createdAt: Date }>`
      select ${campaignColumns}, created_at from app.managed_campaigns
      where ${state ? sql`state = ${state}` : sql`true`} and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toCampaign);
  });
}

export const createCampaign = (session: Session, body: z.infer<typeof createCampaignRequestSchema>, key: string): Promise<Campaign> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "campaigns.create", key, body }, async () => {
      const { rows } = await sql<{ id: string }>`select app.create_campaign(${JSON.stringify(body)}::jsonb, ${requestId()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findCampaign(transaction, id);
  });

export const saveCampaign = (session: Session, id: string, { version, ...content }: z.infer<typeof saveCampaignRequestSchema>): Promise<Campaign> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_campaign(${id}, ${version}, ${JSON.stringify(content)}::jsonb, ${requestId()})`.execute(transaction);
    return findCampaign(transaction, id);
  });

export const actOnCampaign = (session: Session, id: string, body: z.infer<typeof campaignActionRequestSchema>, key: string): Promise<Campaign> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "campaigns.act", key, body: { id, ...body } }, async () => {
      await sql`select app.act_on_campaign(${id}, ${body.action}, ${body.version}, ${requestId()})`.execute(transaction);
      return id;
    });
    return findCampaign(transaction, id);
  });

// ---- Banners, as staff see them ----

const bannerColumns = sql`id, version, campaign_id, place, priority, title, words, button, media_id, phone_media_id, target, archived, shown, pressed`;

/** Without the time it was made, which only puts them in order. */
const toBanner = (row: ManagedBanner): ManagedBanner => ({
  id: row.id,
  version: row.version,
  campaignId: row.campaignId,
  place: row.place,
  priority: row.priority,
  title: row.title,
  words: row.words,
  button: row.button,
  mediaId: row.mediaId,
  phoneMediaId: row.phoneMediaId,
  target: row.target,
  archived: row.archived,
  shown: row.shown,
  pressed: row.pressed,
});

async function findBanner(transaction: Database, id: string): Promise<ManagedBanner> {
  const { rows } = await sql<ManagedBanner>`select ${bannerColumns} from app.managed_banners where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return rows[0];
}

export function listManagedBanners(session: Session, { campaignId, archived, cursor, limit }: z.infer<typeof managedBannersQuerySchema>): Promise<z.infer<typeof managedBannersResponseSchema>> {
  const cursors = pageCursors("managedBanners", campaignId, archived);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<ManagedBanner & { readonly createdAt: Date }>`
      select ${bannerColumns}, created_at from app.managed_banners
      where archived = ${archived} and ${campaignId ? sql`campaign_id = ${campaignId}` : sql`true`} and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toBanner);
  });
}

export const createBanner = (session: Session, body: z.infer<typeof createBannerRequestSchema>, key: string): Promise<ManagedBanner> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "banners.create", key, body }, async () => {
      const { rows } = await sql<{ id: string }>`select app.create_banner(${JSON.stringify(body)}::jsonb, ${requestId()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findBanner(transaction, id);
  });

export const saveBanner = (session: Session, id: string, { version, ...content }: z.infer<typeof saveBannerRequestSchema>): Promise<ManagedBanner> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_banner(${id}, ${version}, ${JSON.stringify(content)}::jsonb, ${requestId()})`.execute(transaction);
    return findBanner(transaction, id);
  });

// ---- Banners, as people see them ----

type Words = Record<Locale, string>;
interface Picture {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly description: Words;
}
interface ShownRow extends Pick<Banner, "id" | "target"> {
  readonly serial: number;
  readonly title: Words;
  readonly words: Words;
  readonly button: Words;
  readonly picture: Picture | null;
  readonly phonePicture: Picture | null;
}

/** For this person, or for a visitor when nobody is signed in. Never keep this reply for someone else. */
export async function showBanners(session: Session | null, { place, locale }: z.infer<typeof bannersQuerySchema>): Promise<z.infer<typeof bannersResponseSchema>> {
  const query = sql<ShownRow>`select * from app.show_banners(${place})`;
  const { rows } = await (session ? asSignedIn(session, (transaction) => query.execute(transaction)) : asVisitor((database) => query.execute(database)));
  const pictureOf = (picture: Picture | null) =>
    picture && { url: pictureAddress(picture.id), width: picture.width, height: picture.height, description: picture.description[locale] };
  return {
    items: rows.map((row) => ({
      id: row.id,
      showId: newShowId(row.serial),
      title: row.title[locale],
      words: row.words[locale],
      button: row.button[locale],
      picture: pictureOf(row.picture),
      phonePicture: pictureOf(row.phonePicture),
      target: row.target,
    })),
  };
}

/** One that this server did not make, or that is too old, is refused without a word about which. */
export async function countBanner(session: Session | null, { showId, event }: z.infer<typeof bannerEventRequestSchema>): Promise<void> {
  const serial = serialOf(showId);
  if (serial === null) throw new ApiError("NOT_FOUND");
  const query = sql`select app.count_banner(${showId}, ${serial}, ${event})`;
  await (session ? asSignedIn(session, (transaction) => query.execute(transaction)) : asVisitor((database) => query.execute(database)));
}
