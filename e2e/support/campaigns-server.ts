import {
  announcementActionRequestSchema,
  announcementSchema,
  bannerEventRequestSchema,
  bannersQuerySchema,
  bannersResponseSchema,
  campaignActionRequestSchema,
  campaignSchema,
  campaignsQuerySchema,
  campaignsResponseSchema,
  createAnnouncementRequestSchema,
  createBannerRequestSchema,
  createCampaignRequestSchema,
  managedAnnouncementSchema,
  managedAnnouncementsQuerySchema,
  managedAnnouncementsResponseSchema,
  managedBannerSchema,
  managedBannersQuerySchema,
  managedBannersResponseSchema,
  saveAnnouncementRequestSchema,
  saveBannerRequestSchema,
  saveCampaignRequestSchema,
  type Banner,
  type Campaign,
  type ManagedAnnouncement,
  type ManagedBanner,
} from "../../src/contracts/campaigns";
import { exampleAnnouncement, exampleCampaign, exampleManagedBanner } from "../../tests/support/operations-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { LibraryServer } from "./library-server";
import { ok, read } from "./site-server";

const nextStates = { schedule: "scheduled", pause: "paused", resume: "running", end: "ended" } as const;
const actionsIn = { draft: ["schedule"], scheduled: ["pause", "end"], running: ["pause", "end"], paused: ["resume", "end"], ended: [] } satisfies Record<Campaign["state"], Campaign["actions"]>;

/** Campaigns with their banners, what each place shows, and announcements. */
export class CampaignsServer extends LibraryServer {
  campaigns: Campaign[] = [structuredClone(exampleCampaign)];
  managedBanners: ManagedBanner[] = [structuredClone(exampleManagedBanner)];
  /** What a place shows now. Empty in every place at first. */
  banners: Partial<Record<ManagedBanner["place"], Banner[]>> = {};
  /** How many fit a chosen audience. */
  audienceSize = 100;
  announcements: ManagedAnnouncement[] = [structuredClone(exampleAnnouncement)];
  hasRoomForEmail = true;

  constructor(identity: IdentityServer) {
    super(identity);
    this.addCampaigns();
    this.addBanners();
    this.addAnnouncements();
  }

  private find<Item extends { id: string }>(items: Item[], id: string): Item {
    const found = items.find((item) => item.id === id);
    if (!found) throw new Refusal("NOT_FOUND");
    return found;
  }

  private addCampaigns() {
    this.on("GET /campaigns", ({ context, query }) => {
      this.staff(context, "campaign.manage");
      const { state } = read(campaignsQuerySchema, query);
      return ok(campaignsResponseSchema, { items: this.campaigns.filter((one) => !state || one.state === state), nextCursor: null });
    });
    this.on("POST /campaigns", ({ context, request }) => {
      this.staff(context, "campaign.manage");
      const made: Campaign = { ...read(createCampaignRequestSchema, this.body(request)), id: this.newId(), version: 1, state: "draft", banners: 0, shown: 0, pressed: 0, orders: null, revenueCents: null, actions: ["schedule"] };
      this.campaigns.unshift(made);
      return ok(campaignSchema, made, 201);
    });
    this.on("GET /campaigns/*", ({ context, parts: [id] }) => {
      this.staff(context, "campaign.manage");
      return ok(campaignSchema, this.find(this.campaigns, id!));
    });
    this.on("PUT /campaigns/*", ({ context, request, parts: [id] }) => {
      this.staff(context, "campaign.manage");
      const { version, ...content } = read(saveCampaignRequestSchema, this.body(request));
      const campaign = this.find(this.campaigns, id!);
      if (campaign.version !== version) throw new Refusal("CONFLICT");
      return ok(campaignSchema, Object.assign(campaign, content, { version: version + 1 }));
    });
    this.on("POST /campaigns/*/actions", ({ context, request, parts: [id] }) => {
      this.staff(context, "campaign.manage");
      const { action, version } = read(campaignActionRequestSchema, this.body(request));
      const campaign = this.find(this.campaigns, id!);
      if (campaign.version !== version || !campaign.actions.includes(action)) throw new Refusal("CONFLICT");
      const { forms, subjects, hasCourseIds, lacksCourseIds } = campaign.audience;
      if (action === "schedule" && [forms, subjects, hasCourseIds, lacksCourseIds].some((list) => list.length > 0) && this.audienceSize < 20) throw new Refusal("VALIDATION_FAILED", [{ path: "audience", code: "INVALID_FORMAT" }]);
      const state = nextStates[action];
      return ok(campaignSchema, Object.assign(campaign, { state, actions: actionsIn[state], version: version + 1 }));
    });
  }

  private addBanners() {
    this.on("GET /managed-banners", ({ context, query }) => {
      this.staff(context, "banner.manage");
      const { campaignId, archived } = read(managedBannersQuerySchema, query);
      return ok(managedBannersResponseSchema, { items: this.managedBanners.filter((one) => one.archived === archived && (!campaignId || one.campaignId === campaignId)), nextCursor: null });
    });
    this.on("POST /managed-banners", ({ context, request }) => {
      this.staff(context, "banner.manage");
      const made: ManagedBanner = { ...read(createBannerRequestSchema, this.body(request)), id: this.newId(), version: 1, archived: false, shown: 0, pressed: 0 };
      this.find(this.campaigns, made.campaignId).banners++;
      this.managedBanners.push(made);
      return ok(managedBannerSchema, made, 201);
    });
    this.on("PUT /managed-banners/*", ({ context, request, parts: [id] }) => {
      this.staff(context, "banner.manage");
      const { version, ...content } = read(saveBannerRequestSchema, this.body(request));
      const banner = this.find(this.managedBanners, id!);
      if (banner.version !== version) throw new Refusal("CONFLICT");
      return ok(managedBannerSchema, Object.assign(banner, content, { version: version + 1 }));
    });
    this.on("GET /banners", ({ query }) => ok(bannersResponseSchema, { items: this.banners[read(bannersQuerySchema, query).place] ?? [] }));
    this.on("POST /banner-events", ({ request }) => {
      read(bannerEventRequestSchema, this.body(request));
      return { status: 204 };
    });
  }

  private addAnnouncements() {
    /** A tutor sees and writes only what goes to own courses. */
    const checkAudience = (context: Parameters<typeof this.staff>[0], audience: ManagedAnnouncement["audience"]) => {
      const viewer = this.staff(context, "announcement.send");
      if (audience.kind !== "course" && !viewer.workspaces.some((one) => one === "admin" || one === "marketing")) throw new Refusal("ACTION_FORBIDDEN");
    };
    this.on("GET /managed-announcements", ({ context, query }) => {
      this.staff(context, "announcement.send");
      const { state } = read(managedAnnouncementsQuerySchema, query);
      return ok(managedAnnouncementsResponseSchema, { items: this.announcements.filter((one) => !state || one.state === state), nextCursor: null });
    });
    this.on("POST /managed-announcements", ({ context, request }) => {
      const content = read(createAnnouncementRequestSchema, this.body(request));
      checkAudience(context, content.audience);
      if (content.alsoEmail && !this.hasRoomForEmail) throw new Refusal("VALIDATION_FAILED", [{ path: "alsoEmail", code: "INVALID_FORMAT" }]);
      const made: ManagedAnnouncement = { ...content, id: this.newId(), version: 1, state: "draft", sendAt: null, sentAt: null, reaches: 3, read: 0, byName: "Tai Man Chan", actions: ["send", "schedule"] };
      this.announcements.unshift(made);
      return ok(managedAnnouncementSchema, made, 201);
    });
    this.on("PUT /managed-announcements/*", ({ context, request, parts: [id] }) => {
      const { version, ...content } = read(saveAnnouncementRequestSchema, this.body(request));
      checkAudience(context, content.audience);
      const announcement = this.find(this.announcements, id!);
      if (announcement.version !== version) throw new Refusal("CONFLICT");
      return ok(managedAnnouncementSchema, Object.assign(announcement, content, { version: version + 1 }));
    });
    this.on("POST /managed-announcements/*/actions", ({ context, request, parts: [id] }) => {
      this.staff(context, "announcement.send");
      const { action, version, sendAt } = read(announcementActionRequestSchema, this.body(request));
      const announcement = this.find(this.announcements, id!);
      if (announcement.version !== version || !announcement.actions.includes(action)) throw new Refusal("CONFLICT");
      const change =
        action === "send"
          ? { state: "sent" as const, sentAt: this.now(), sendAt: null, actions: ["withdraw" as const] }
          : action === "schedule"
            ? { state: "scheduled" as const, sendAt, actions: ["withdraw" as const] }
            : { state: "withdrawn" as const, actions: [] };
      return ok(managedAnnouncementSchema, Object.assign(announcement, change, { version: version + 1 }));
    });
    this.on("GET /announcements/*", ({ context, query, parts: [id] }) => {
      if (!this.identity.readyViewer(context)) throw new Refusal("UNAUTHENTICATED");
      const { title, words, sentAt, byName, target, state } = this.find(this.announcements, id!);
      if (state !== "sent" || !sentAt) throw new Refusal("NOT_FOUND");
      const locale = query.get("locale") as "en" | "zh-HK";
      return ok(announcementSchema, { id: id!, title: title[locale], words: words[locale], byName, at: sentAt, courseTitle: null, target });
    });
  }
}
