import { localeQuerySchema } from "../../src/contracts/catalogue";
import { addSiteMediaRequestSchema, managedMenusSchema, saveSiteMediaRequestSchema, siteMediaQuerySchema, siteMediaResponseSchema, siteMediaSchema, siteMenusSchema, type SiteMedia, type SiteMenus } from "../../src/contracts/operations";
import {
  announcePolicyRequestSchema,
  answerFeedbackRequestSchema,
  dataRequestActionSchema,
  dataRequestSchema,
  dataRequestsResponseSchema,
  feedbackResponseSchema,
  managedDataRequestSchema,
  managedDataRequestsQuerySchema,
  managedDataRequestsResponseSchema,
  managedFeedbackQuerySchema,
  managedFeedbackResponseSchema,
  managedFeedbackSchema,
  noticeGroups,
  notificationPreferencesSchema,
  openDataRequestSchema,
  policyChangesResponseSchema,
  preferencesSchema,
  retentionDecisionRequestSchema,
  retentionResponseSchema,
  saveNotificationPreferencesRequestSchema,
  sendFeedbackRequestSchema,
  tutorRatingsResponseSchema,
  type DataRequest,
  type Feedback,
  type ManagedDataRequest,
  type ManagedFeedback,
  type NotificationPreferences,
  type Preferences,
  type RetentionItem,
} from "../../src/contracts/requests";
import { exampleManagedDataRequest, exampleManagedFeedback, exampleMenus, exampleNotificationPreferences, examplePreferences, exampleSiteMedia } from "../../tests/support/operations-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { ok, read } from "./site-server";
import { SystemServer } from "./system-server";

const at = "2027-01-05T02:00:00.000Z";

/** Pictures and menus of the site, and what each person sets, asks and tells for themselves. */
export class PreferencesServer extends SystemServer {
  siteMedia: SiteMedia[] = [{ ...structuredClone(exampleSiteMedia), url: "/logo.png" }];
  managedMenus: SiteMenus & { version: number } = { ...structuredClone(exampleMenus), version: 1 };
  preferences: Preferences = { ...structuredClone(examplePreferences), academic: { examYear: null, form: null, subjects: [] } };
  noticePreferences: NotificationPreferences = {
    ...structuredClone(exampleNotificationPreferences),
    groups: noticeGroups.map((group) => ({ group, onSite: true, byEmail: group !== "marketing", canEmail: group !== "reminders" })),
    quiet: null,
  };
  ownDataRequests: DataRequest[] = [];
  /** What each new request said about paid access. */
  givenUp: (boolean | undefined)[] = [];
  dataDesk: ManagedDataRequest[] = [{ ...structuredClone(exampleManagedDataRequest), actions: ["delete", "refuse"] }];
  retention: RetentionItem[] = [{ id: "00000000-0000-4000-8000-000000009401", kind: "closedTicket", label: "TEST-0007", lastUsedOn: "2025-10-01", records: 4 }];
  ownFeedback: Feedback[] = [];
  feedbackDesk: ManagedFeedback[] = [structuredClone(exampleManagedFeedback)];
  policyChanges: (typeof policyChangesResponseSchema)["_output"]["items"] = [];

  constructor(identity: IdentityServer) {
    super(identity);
    this.addSitePictures();
    this.addOwnChoices();
    this.addDataRequests();
    this.addFeedback();
  }

  private addSitePictures() {
    this.on("GET /site-media", ({ context, query }) => {
      this.staff(context, "media.manage", "role.grant", "campaign.manage");
      const { q, archived } = read(siteMediaQuerySchema, query);
      return ok(siteMediaResponseSchema, { items: this.siteMedia.filter((one) => one.archived === archived && (!q || JSON.stringify(one.description).includes(q))), nextCursor: null });
    });
    this.on("POST /site-media", ({ context, request }) => {
      this.staff(context, "media.manage");
      const added = { ...exampleSiteMedia, id: this.newId(), ...read(addSiteMediaRequestSchema, this.body(request)) };
      this.siteMedia.unshift(added);
      return ok(siteMediaSchema, added, 201);
    });
    this.on("PUT /site-media/*", ({ context, request, parts: [id] }) => {
      this.staff(context, "media.manage");
      const { version, ...rest } = read(saveSiteMediaRequestSchema, this.body(request));
      const found = this.siteMedia.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      if (found.version !== version) throw new Refusal("CONFLICT");
      Object.assign(found, rest, { version: version + 1 });
      return ok(siteMediaSchema, found);
    });
    this.on("GET /site-menus", () => {
      // Until staff save the menus, the site shows its own.
      const { header, footer } = this.managedMenus.version > 1 ? this.managedMenus : { header: [], footer: [] };
      return ok(siteMenusSchema, { header, footer });
    });
    this.on("GET /managed-menus", ({ context }) => {
      this.staff(context, "page.publish");
      return ok(managedMenusSchema, this.managedMenus);
    });
    this.on("PUT /managed-menus", ({ context, request }) => {
      this.staff(context, "page.publish");
      const menus = read(managedMenusSchema, this.body(request));
      if (menus.version !== this.managedMenus.version) throw new Refusal("CONFLICT");
      this.managedMenus = { ...menus, version: menus.version + 1 };
      return ok(managedMenusSchema, this.managedMenus);
    });
  }

  /** Whoever is signed in, a student or staff. */
  private person(context: Parameters<IdentityServer["readyViewer"]>[0]) {
    const viewer = this.identity.readyViewer(context);
    if (!viewer) throw new Refusal("UNAUTHENTICATED");
    return viewer;
  }

  private addOwnChoices() {
    this.on("GET /account/preferences", ({ context }) => {
      this.person(context);
      return ok(preferencesSchema, this.preferences);
    });
    this.on("PUT /account/preferences", ({ context, request }) => {
      this.person(context);
      const next = read(preferencesSchema, this.body(request));
      if (next.version !== this.preferences.version) throw new Refusal("CONFLICT");
      this.preferences = { ...next, version: next.version + 1 };
      return ok(preferencesSchema, this.preferences);
    });
    this.on("GET /account/notification-preferences", ({ context }) => {
      this.person(context);
      return ok(notificationPreferencesSchema, this.noticePreferences);
    });
    this.on("PUT /account/notification-preferences", ({ context, request }) => {
      this.person(context);
      const { version, groups, quiet } = read(saveNotificationPreferencesRequestSchema, this.body(request));
      if (version !== this.noticePreferences.version) throw new Refusal("CONFLICT");
      this.noticePreferences = { version: version + 1, quiet, groups: this.noticePreferences.groups.map((one) => ({ ...one, ...groups.find(({ group }) => group === one.group) })) };
      return ok(notificationPreferencesSchema, this.noticePreferences);
    });
    this.on("GET /policy-changes", () => ok(policyChangesResponseSchema, { items: this.policyChanges }));
    this.on("POST /policy-changes", ({ context, request }) => {
      this.staff(context, "policy.publish");
      const { summary } = read(announcePolicyRequestSchema, this.body(request));
      this.proven(context);
      this.policyChanges = [{ key: "terms", title: "Terms of use", summary: summary.en, announcedAt: at, startsAt: "2027-02-01T00:00:00.000Z" }];
      return { status: 204 };
    });
  }

  private addDataRequests() {
    this.on("GET /data-requests", ({ context }) => {
      this.person(context);
      return ok(dataRequestsResponseSchema, { items: this.ownDataRequests, nextCursor: null });
    });
    this.on("POST /data-requests", ({ context, request }) => {
      this.person(context);
      const { kind, message, givesUpAccess } = read(openDataRequestSchema, this.body(request));
      this.proven(context);
      if (this.ownDataRequests.some((one) => one.kind === kind && one.state === "open")) throw new Refusal("CONFLICT");
      const opened: DataRequest = { id: this.newId(), number: `DATA-010${this.ownDataRequests.length}`, kind, state: "open", message, createdAt: at, answerBy: "2027-02-14", answer: null, copy: null, canWithdraw: true };
      this.ownDataRequests.unshift(opened);
      this.givenUp.push(givesUpAccess);
      return ok(dataRequestSchema, opened, 201);
    });
    const own = (id: string | undefined) => {
      const found = this.ownDataRequests.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      return found;
    };
    this.on("POST /data-requests/*/withdraw", ({ context, parts: [id] }) => {
      this.person(context);
      Object.assign(own(id), { state: "withdrawn", canWithdraw: false });
      return { status: 204 };
    });
    this.on("POST /data-requests/*/copy", ({ context, parts: [id] }) => {
      this.person(context);
      if (!own(id).copy) throw new Refusal("NOT_FOUND");
      this.proven(context);
      return { status: 200, json: { account: { name: "Test Student" } } };
    });
    this.on("GET /managed-data-requests", ({ context, query }) => {
      this.staff(context, "dataRequest.manage");
      const { state, kind } = read(managedDataRequestsQuerySchema, query);
      return ok(managedDataRequestsResponseSchema, { items: this.dataDesk.filter((one) => (!state || one.state === state) && (!kind || one.kind === kind)), nextCursor: null });
    });
    const desk = (id: string | undefined) => {
      const found = this.dataDesk.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      return found;
    };
    this.on("GET /managed-data-requests/*", ({ context, parts: [id] }) => {
      this.staff(context, "dataRequest.manage");
      return ok(managedDataRequestSchema, desk(id));
    });
    this.on("POST /managed-data-requests/*/actions", ({ context, request, parts: [id] }) => {
      this.staff(context, "dataRequest.manage");
      const { action, version, answer, confirm } = read(dataRequestActionSchema, this.body(request));
      const found = desk(id);
      if (found.version !== version) throw new Refusal("CONFLICT");
      if (!found.actions.includes(action)) throw new Refusal("ACTION_FORBIDDEN");
      if (action === "delete") {
        if (confirm !== found.number) throw new Refusal("VALIDATION_FAILED", [{ path: "confirm", code: "INVALID_FORMAT" }]);
        this.proven(context);
      }
      Object.assign(found, { version: version + 1, answer }, action === "take" ? { state: "inWork" } : action === "makeCopy" ? {} : { state: action === "refuse" ? "refused" : "done", actions: [] });
      return ok(managedDataRequestSchema, found);
    });
    this.on("GET /retention", ({ context }) => {
      this.staff(context, "dataRequest.manage");
      return ok(retentionResponseSchema, { items: this.retention, nextCursor: null });
    });
    this.on("POST /retention/*", ({ context, request, parts: [id] }) => {
      this.staff(context, "dataRequest.manage");
      read(retentionDecisionRequestSchema, this.body(request));
      if (!this.retention.some((one) => one.id === id)) throw new Refusal("NOT_FOUND");
      this.proven(context);
      this.retention = this.retention.filter((one) => one.id !== id);
      return { status: 204 };
    });
  }

  private addFeedback() {
    this.on("GET /feedback", ({ context }) => {
      this.person(context);
      return ok(feedbackResponseSchema, { items: this.ownFeedback, nextCursor: null });
    });
    this.on("POST /feedback", ({ context, request }) => {
      this.person(context);
      const { id, kind, message, stars } = read(sendFeedbackRequestSchema, this.body(request));
      if (!this.ownFeedback.some((one) => one.id === id)) this.ownFeedback.unshift({ id, kind, at, message, stars, state: "open", answer: null });
      return { status: 204 };
    });
    /** A tutor gets it for their own courses. */
    const reader = (context: Parameters<IdentityServer["readyViewer"]>[0]) => {
      const viewer = this.person(context);
      if (!viewer.workspaces.includes("tutor")) this.staff(context, "feedback.answer");
    };
    this.on("GET /managed-feedback", ({ context, query }) => {
      reader(context);
      const { kind, state } = read(managedFeedbackQuerySchema, query);
      return ok(managedFeedbackResponseSchema, { items: this.feedbackDesk.filter((one) => (!kind || one.kind === kind) && (!state || one.state === state)), nextCursor: null });
    });
    this.on("POST /managed-feedback/*/answer", ({ context, request, query, parts: [id] }) => {
      reader(context);
      read(localeQuerySchema, query);
      const { version, state, answer } = read(answerFeedbackRequestSchema, this.body(request));
      const found = this.feedbackDesk.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      if (found.version !== version) throw new Refusal("CONFLICT");
      Object.assign(found, { version: version + 1, state, answer });
      return ok(managedFeedbackSchema, found);
    });
    this.on("GET /tutor-ratings", ({ context }) => {
      reader(context);
      return ok(tutorRatingsResponseSchema, {
        items: [
          { courseId: "00000000-0000-4000-8000-000000009501", title: { en: "Example course", "zh-HK": "例子課程" }, ratings: 6, average: 4.5 },
          { courseId: "00000000-0000-4000-8000-000000009502", title: { en: "New course", "zh-HK": "新課程" }, ratings: 2, average: null },
        ],
      });
    });
  }
}
