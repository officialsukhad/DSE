import { expect, type Page } from "@playwright/test";
import type { Banner } from "../src/contracts/campaigns";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { algebraDraft } from "../tests/support/catalogue-examples";
import { exampleAnnouncement, exampleBanner, exampleCampaign, exampleManagedBanner } from "../tests/support/operations-examples";
import { button, choose, confirmHeld, field, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const c = en.campaigns;
const a = en.announcements;
const said = (page: Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words });
const both = (label: string) => [en.publishing.inLanguage.replace("{field}", label).replace("{language}", en.publishing.language.en), en.publishing.inLanguage.replace("{field}", label).replace("{language}", en.publishing.language["zh-HK"])] as const;
const fillBoth = async (page: Page, label: string, english: string, chinese: string) => {
  await field(page, both(label)[0]).fill(english);
  await field(page, both(label)[1]).fill(chinese);
};

test("Marketing makes a campaign, sees each banner in both languages and widths, and plans it", async ({ page, site, signedInAs }) => {
  signedInAs("marketing");
  await page.goto("/en/marketing/campaigns");
  await button(page, c.new).click();
  await field(page, c.name).fill("Spring offer");
  await button(page, c.new).click();
  await expect(heading(page)).toHaveText("Spring offer");
  await expect(page.getByText(c.bannerFirst)).toBeVisible();
  await expect(button(page, c.actions.schedule)).toBeDisabled();

  await button(page, c.newBanner).click();
  await fillBoth(page, c.bannerTitle, "Learn algebra", "學習代數");
  await choose(page, c.leadsTo, c.targets.dailyGame);
  await button(page, c.saveBanner).click();
  await expect(page.getByText(c.needsButton).first()).toBeVisible();
  await fillBoth(page, c.button, "Play today", "今日試玩");
  await expect(page.getByRole("figure")).toHaveCount(4);
  await expectAccessible(page);
  await button(page, c.saveBanner).click();
  await expect(said(page, c.bannerSaved)).toBeVisible();
  await expect(page.getByRole("figure")).toHaveCount(4);
  await expect(page.getByRole("figure").last()).toContainText("今日試玩");
  await expect(page.getByText(c.startFirst)).toBeVisible();

  await page.getByLabel(c.startsAt).fill("2027-02-01T09:00");
  await page.getByLabel(c.endsAt).fill("2027-01-01T09:00");
  await choose(page, c.whoSees, c.who.students);
  await page.getByRole("checkbox", { name: "S5" }).check({ force: true });
  await expect(page.getByText(c.saveFirst)).toBeVisible();
  await button(page, c.save).click();
  await expect(page.getByText(c.endsLater)).toBeVisible();
  await page.getByLabel(c.endsAt).fill("2027-02-20T09:00");
  await button(page, c.save).click();
  await expect(said(page, c.saved)).toBeVisible();
  expect(site.campaigns[0]).toMatchObject({ startsAt: "2027-02-01T01:00:00.000Z", audience: { who: "students", forms: ["s5"] } });

  // A group that is too small is refused, and the page says why.
  site.audienceSize = 19;
  await button(page, c.actions.schedule).click();
  await confirmHeld(page, c.actions.schedule);
  await expect(page.getByText(c.tooFew)).toBeVisible();
  site.audienceSize = 20;
  await confirmHeld(page, c.actions.schedule);
  await expect(said(page, c.actionDone.schedule)).toBeVisible();
  await expect(button(page, c.actions.pause)).toBeVisible();
});

test("a campaign changed elsewhere keeps what was typed, and a copy brings its banners after a failure", async ({ page, site, signedInAs }) => {
  signedInAs("marketing");
  await page.goto(`/en/marketing/campaigns/${exampleCampaign.id}`);
  await field(page, c.name).fill("My name for it");
  Object.assign(site.campaigns[0]!, { name: "Another name", version: 2 });
  await button(page, c.save).click();
  await expect(page.getByText(en.kept.changedElsewhere)).toBeVisible();
  await button(page, en.kept.keepMine).click();
  await button(page, c.save).click();
  await expect(heading(page)).toHaveText("My name for it");

  site.managedBanners.push({ ...structuredClone(exampleManagedBanner), id: "00000000-0000-4000-8000-000000009801", title: { en: "Second", "zh-HK": "第二" } });
  await page.reload();
  site.refuseNext("POST /managed-banners", "PROVIDER_UNAVAILABLE");
  await button(page, c.copy).click();
  await expect(page.getByText("2 banners were not copied yet.")).toBeVisible();
  await button(page, c.copyRest).click();
  await expect(said(page, "Copy of My name for it is ready")).toBeVisible();
  expect(site.campaigns).toHaveLength(2);
  expect(site.managedBanners.filter(({ campaignId }) => campaignId === site.campaigns[0]!.id)).toHaveLength(2);
  await page.getByRole("link", { name: c.openCopy }).click();
  await expect(heading(page)).toHaveText("Copy of My name for it");
});

test("Content changes and archives a banner, and cannot open campaigns", async ({ page, site, signedInAs }) => {
  signedInAs("content");
  await page.goto("/en/content/banners");
  await expect(page.getByText(c.newByMarketing)).toBeVisible();
  await button(page, `${c.edit}: Example title`).click();
  await fillBoth(page, c.bannerTitle, "New title", "新標題");
  await page.getByRole("checkbox", { name: c.archive }).check({ force: true });
  await button(page, c.saveBanner).click();
  await expect(said(page, c.bannerSaved)).toBeVisible();
  await expect(page.getByText(c.noBanners)).toBeVisible();
  expect(site.managedBanners[0]).toMatchObject({ archived: true, title: { en: "New title" } });
  await page.goto("/en/content/campaigns");
  await expect(heading(page)).toHaveText(en.error.notFound.title);
});

const place = (page: Page) => page.getByRole("complementary").filter({ has: page.getByRole("button", { name: new RegExp(`^${en.banners.hide}: `) }) });
const strip: Banner = { ...exampleBanner, id: "00000000-0000-4000-8000-000000009811", showId: "00000000-0000-4000-8000-000000009812", title: "Strip title" };

test("a visitor sees a banner, which counts once for shown and once for pressed, and can hide it for good", async ({ page, site }) => {
  site.banners = { homeTop: [exampleBanner], strip: [strip] };
  await page.goto("/en");
  await expect(place(page)).toHaveCount(2);
  await expect(place(page).first()).toContainText("Strip title");
  await expectAccessible(page);
  await expectFits(page);
  const events = (showId: string) => site.requestsTo("POST /banner-events").map(({ body }) => body as { showId: string; event: string }).filter((one) => one.showId === showId).map(({ event }) => event);
  await place(page).last().scrollIntoViewIfNeeded();
  await expect.poll(() => events(exampleBanner.showId)).toEqual(["shown"]);
  await expect.poll(() => events(strip.showId)).toEqual(["shown"]);
  await button(page, `${en.banners.hide}: Strip title`).click();
  await expect(place(page)).toHaveCount(1);
  await expect.poll(() => events(strip.showId)).toEqual(["shown", "hidden"]);
  await page.reload();
  await expect(place(page)).toHaveCount(1);
  await expect(page.getByText("Strip title")).toHaveCount(0);
  await place(page).getByRole("link", { name: "See the course" }).click();
  await expect(page).toHaveURL(/\/en\/courses\/example-course$/);
  expect(events(exampleBanner.showId).filter((event) => event === "pressed")).toHaveLength(1);
});

test("a visitor sees the same banner at most three times in a visit", async ({ page, site }) => {
  site.banners = { catalogue: [exampleBanner] };
  await page.goto("/en/courses");
  for (let time = 1; time <= 3; time++) {
    await expect(place(page), `time ${time}`).toBeVisible();
    await expect.poll(() => site.requestsTo("POST /banner-events").length).toBe(time);
    await page.reload();
  }
  await expect.poll(() => site.requestsTo("GET /banners").length).toBe(4);
  await expect(place(page)).toHaveCount(0);
});

test("pages work without banners, whatever happens to them", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.refuseNext("GET /banners", "PROVIDER_UNAVAILABLE");
  await page.goto("/en/student");
  await expect(heading(page)).toHaveText(en.home.title);
  await expect(place(page)).toHaveCount(0);
});

test("a tutor writes to an own course, sends it, and withdraws it", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  site.announcements = [];
  const viewer = site.identity.readyViewer(page.context())!;
  site.addCourse(algebraDraft, { working: null, live: { number: 1, state: "published", since: "2026-12-01T00:00:00.000Z", content: algebraDraft }, ownerId: viewer.id, ownerName: "Tai Man Chan" });
  await page.goto("/en/tutor/announcements");
  await expect(page.getByText(a.none)).toBeVisible();
  await button(page, a.new).click();
  await expect(page.getByLabel(a.audience)).toHaveCount(0);
  await choose(page, a.course, algebraDraft.title.en);
  await fillBoth(page, a.announcementTitle, "New lesson", "新一課");
  await fillBoth(page, a.words, "Lesson 4 is ready.\nSee you there.", "第四課已準備好。");
  await page.getByRole("checkbox", { name: a.alsoEmail }).check({ force: true });
  await expectAccessible(page);
  site.hasRoomForEmail = false;
  await button(page, a.save).click();
  await expect(page.getByText(a.noRoomForEmail)).toBeVisible();
  await page.getByRole("checkbox", { name: a.alsoEmail }).uncheck({ force: true });
  await button(page, a.save).click();
  await expect(said(page, a.saved)).toBeVisible();
  await expect(page.getByText("It would reach 3 people now.")).toBeVisible();

  await button(page, `${a.actions.send}: New lesson`).click();
  await confirmHeld(page, a.actions.send);
  await expect(said(page, a.actionDone.send)).toBeVisible();
  await page.goto(`/en/account/announcements/${site.announcements[0]!.id}`);
  await expect(heading(page)).toHaveText("New lesson");
  await expect(page.getByText("See you there.")).toBeVisible();
  await expectAccessible(page);

  await page.goto("/en/tutor/announcements");
  await button(page, `${a.actions.withdraw}: New lesson`).click();
  await confirmHeld(page, a.actions.withdraw);
  await expect(said(page, a.actionDone.withdraw)).toBeVisible();
  await page.goto(`/en/account/announcements/${site.announcements[0]!.id}`);
  await expect(page.getByText(en.error.notFound.title)).toBeVisible();
});

test("the pages in Chinese on a phone", async ({ page, site, signedInAs }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  signedInAs("admin");
  site.banners = { homeTop: [exampleBanner] };
  for (const [address, title] of [
    ["/zh-HK/admin/campaigns", zh.campaigns.title],
    [`/zh-HK/admin/campaigns/${exampleCampaign.id}`, exampleCampaign.name],
    ["/zh-HK/admin/banners", zh.campaigns.banners],
    ["/zh-HK/admin/announcements", zh.announcements.title],
  ] as const) {
    await page.goto(address);
    await expect(heading(page)).toHaveText(title);
    await expectFits(page);
    await expectAccessible(page);
  }
  await expect(page.getByText(exampleAnnouncement.title["zh-HK"]).first()).toBeVisible();
  await page.goto("/zh-HK");
  await expect(page.getByRole("complementary", { name: `${zh.banners.label}: Example title` })).toBeVisible();
  await expectFits(page);
});
