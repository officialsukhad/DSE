import { expect, type Page } from "@playwright/test";
import type { CourseDraft } from "../src/contracts/publishing";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { algebraDraft, contentDrafts, emptyDraft } from "../tests/support/catalogue-examples";
import { button, choose, defaultEmail, field, heading } from "./support/identity-pages";
import { goodCode, password } from "./support/identity-server";
import { expectAccessible, expectFits, test } from "./support/site-test";

const w = en.publishing;
const c = en.courseEditor;
/** Not the lines that say that everything, or nothing, is saved. */
const savedNow = (page: Page) => page.getByRole("status").filter({ hasText: /^Saved\.$/ });
const language = (label: string, name: "en" | "zh-HK") =>
  w.inLanguage.replace("{field}", label).replace("{language}", w.language[name]);
const inEnglish = (page: Page, label: string) => field(page, language(label, "en"));
const inChinese = (page: Page, label: string) => field(page, language(label, "zh-HK"));
const said = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
/** Answers the questions that come before a sensitive change. */
async function prove(page: Page) {
  await page.getByLabel(en.identity.currentPassword, { exact: true }).fill(password);
  await page.keyboard.press("Enter");
  await field(page, en.identity.secondStepCode).fill(goodCode);
  await page.keyboard.press("Enter");
}
const note = "Please explain the second lesson.\nThe price is fine.";

/** `signedInAs` gives everyone the same made-up account. */
const ownerOf = (site: { identity: { accounts: Map<string, { email: string }> } }) => site.identity.accounts.get(defaultEmail)!;

async function ownCourse(page: Page, site: Parameters<Parameters<typeof test>[2]>[0]["site"], content: CourseDraft, change = {}) {
  // Its page asks the server, which knows the viewer's identifier.
  const viewer = site.identity.readyViewer(page.context())!;
  return site.addCourse(content, { ownerId: viewer.id, ownerName: "Tai Man Chan", ...change });
}

test("a tutor writes a course, sees what is missing, and sends it for approval", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  await page.goto("/en/tutor/course-builder");
  await expect(page.getByText(c.none)).toBeVisible();
  await button(page, c.newCourse).click();
  await inChinese(page, c.field.title).fill("虛構課程");
  await button(page, w.create).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await choose(page, c.field.subject, "Mathematics");
  await button(page, w.create).click();
  await expect(page).toHaveURL(/course-builder\/[0-9a-f-]{36}$/);
  await expect(heading(page)).toHaveText("虛構課程");

  // Nothing is sent while something is missing, and each point leads to its field.
  await button(page, w.action.submit).click();
  const missing = page.getByRole("group", { name: w.missing });
  await expect(missing).toBeFocused();
  await missing.getByRole("button", { name: language(c.field.summary, "en") }).click();
  await expect(inEnglish(page, c.field.summary)).toBeFocused();
  expect(site.managed[0]!.working!.state).toBe("draft");

  await inEnglish(page, c.field.summary).fill("A made-up summary.");
  await inChinese(page, c.field.summary).fill("虛構摘要。");
  await inEnglish(page, c.field.description).fill("# Who it is for\nMade-up students.\n- One\n- Two\n\n[Courses](/en/courses)");
  await inChinese(page, c.field.description).fill("虛構簡介。");
  await button(page, c.addObjective).click();
  await expect(page.locator('[name="objectives.0.en"]')).toBeFocused();
  await page.locator('[name="objectives.0.en"]').fill("Solve it.");
  await page.locator('[name="objectives.0.zh-HK"]').fill("解題。");

  await page.getByRole("tab", { name: c.tabs.basics }).click();
  await inEnglish(page, c.field.title).fill("Made-up course");
  await field(page, w.address).fill("Made Up");
  await field(page, c.field.price).fill("480.5");
  await field(page, c.field.accessDays).fill("5000");
  await page.getByText(en.course.form.s6, { exact: true }).click();
  await button(page, w.save).click();
  const wrong = page.getByRole("group", { name: w.checkThese });
  await expect(wrong.getByRole("listitem")).toHaveCount(2);
  // The cursor goes to the first wrong field once, and then stays where someone types.
  await expect(field(page, w.address)).toBeFocused();
  await field(page, c.field.price).pressSequentially("1");
  await expect(field(page, c.field.price)).toBeFocused();
  await field(page, c.field.price).fill("480.5");
  await field(page, w.address).fill("made-up");
  await field(page, c.field.accessDays).fill("365");

  await page.getByRole("tab", { name: c.tabs.outline }).click();
  for (const [index, title] of ["First", "Second"].entries()) {
    await button(page, c.addModule).click();
    await page.locator(`[name="modules.${index}.title.en"]`).fill(title);
    await page.locator(`[name="modules.${index}.title.zh-HK"]`).fill(`${title}章`);
    await button(page, c.addLesson).click();
    await page.locator(`[name="modules.${index}.lessons.0.title.en"]`).fill("Lesson");
    await page.locator(`[name="modules.${index}.lessons.0.title.zh-HK"]`).fill("課堂");
  }
  await page.getByRole("button", { name: "Move Chapter 2: Second up" }).press("Enter");
  await expect(said(page, "is now number 1 of 2")).toBeVisible();
  // The one that moved keeps the focus, on the button that still works.
  await expect(page.getByRole("button", { name: "Move Chapter 1: Second down" })).toBeFocused();

  await expect(button(page, w.action.submit)).toBeDisabled();
  await button(page, w.save).click();
  await expect(savedNow(page)).toBeVisible();
  const { content } = site.managed[0]!.working!;
  expect(content.price).toEqual({ amountCents: 48_050, currency: "HKD" });
  expect(content.modules.map(({ title }) => title.en)).toEqual(["Second", "First"]);
  expect(content.description.en.map(({ kind }) => kind)).toEqual(["heading", "paragraph", "list", "link"]);

  await button(page, w.action.submit).click();
  await expect(said(page, w.done.submit)).toBeFocused();
  await expect(page.getByText(w.cannotEditReview)).toBeVisible();
  await button(page, w.action.takeBack).click();
  await expect(button(page, w.save)).toBeVisible();
});

test("typed text survives someone else's change, another page and an ended session", async ({ page, context, site, signedInAs }) => {
  signedInAs("tutor");
  const course = await ownCourse(page, site, algebraDraft);
  const address = `/en/tutor/course-builder/${course.id}`;
  await page.goto(address);
  const title = inEnglish(page, c.field.title);
  await title.fill("My title");
  await expect(said(page, w.unsaved)).toBeVisible();

  // Moving inside the site, and changing language, keep it.
  await page.getByRole("link", { name: w.backToList }).click();
  await page.getByRole("link", { name: algebraDraft.title.en }).click();
  await expect(title).toHaveValue("My title");

  course.version++;
  course.working!.content = { ...algebraDraft, title: { en: "Their title", "zh-HK": "他們的標題" } };
  await button(page, w.save).click();
  await expect(page.getByText(w.conflictTitle)).toBeVisible();
  await expect(title).toHaveValue("My title");
  await button(page, w.keepMine).click();

  site.identity.endSession(context);
  await button(page, w.save).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await field(dialog, en.identity.email).fill(ownerOf(site).email);
  await dialog.getByLabel(en.identity.password, { exact: true }).fill(password);
  await page.keyboard.press("Enter");
  await field(dialog, en.identity.secondStepCode).fill(goodCode);
  await page.keyboard.press("Enter");
  await expect(savedNow(page)).toBeVisible();
  expect(course.working!.content.title.en).toBe("My title");

  // Dropping the text shows the newest version.
  await title.fill("Another");
  course.version++;
  course.working!.content = { ...algebraDraft, title: { en: "Their second title", "zh-HK": "標題" } };
  await button(page, w.save).click();
  await button(page, w.takeTheirs).click();
  await expect(title).toHaveValue("Their second title");
});

test("a Super admin compares, returns, approves, times and withdraws a course", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  const newer = { ...algebraDraft, price: { amountCents: 70_000, currency: "HKD" as const } };
  const course = site.addCourse(newer, {
    working: { number: 2, state: "inReview", publishAt: null, content: newer },
    live: { number: 1, state: "published", since: "2026-12-26T09:00:00Z", content: algebraDraft },
  });
  await page.goto("/en/admin/course-approvals");
  await page.getByRole("link", { name: algebraDraft.title.en }).click();
  await expect(page.getByText("HK$630")).toBeVisible();
  await expect(page.getByRole("heading", { name: algebraDraft.title.en })).toHaveCount(2);

  await button(page, w.action.return).click();
  await button(page, w.action.return).click();
  await expect(page.getByText(w.noteMissing)).toBeVisible();
  await field(page, w.comments).fill(note);
  await button(page, w.action.return).click();
  await expect(said(page, w.done.return)).toBeFocused();
  expect(course.history[0]!.note).toBe(note);

  course.working!.state = "inReview";
  course.version++;
  await page.reload();
  site.identity.forgetConfirmations();
  await button(page, w.action.approve).click();
  await prove(page);
  await expect(said(page, w.done.approve)).toBeVisible();

  await button(page, w.action.publish).click();
  await choose(page, w.when, w.later);
  await button(page, w.action.publish).click();
  await expect(page.getByText(w.timeMissing)).toBeVisible();
  await page.getByLabel(w.publishTime).fill("2099-01-02T00:30");
  await button(page, w.action.publish).click();
  await expect(said(page, "It goes public 2 Jan 2099")).toBeVisible();
  // Half past midnight in Hong Kong is still the day before in UTC.
  expect(course.working!.publishAt).toBe("2099-01-01T16:30:00.000Z");

  await button(page, w.action.takeBack).click();
  await expect(said(page, w.done.takeBack)).toBeVisible();
  await button(page, w.action.publish).click();
  await button(page, w.action.publish).click();
  await expect(said(page, w.done.publish)).toBeVisible();
  expect(course.live!.content.price!.amountCents).toBe(70_000);
  await button(page, w.action.withdraw).click();
  await field(page, w.withdrawReason).fill("A made-up reason.");
  await button(page, w.action.withdraw).click();
  await expect(said(page, w.done.withdraw)).toBeVisible();
  expect(course.live!.state).toBe("withdrawn");
});

test("nobody decides about their own course, and a decision made meanwhile is not repeated", async ({ page, site, signedInAs }) => {
  signedInAs("tutor", "admin");
  const inReview = { working: { number: 1, state: "inReview", publishAt: null, content: algebraDraft } };
  const own = await ownCourse(page, site, algebraDraft, inReview);
  await page.goto(`/en/admin/course-approvals/${own.id}`);
  await expect(page.getByText(c.ownCourse)).toBeVisible();
  await expect(button(page, w.action.approve)).toHaveCount(0);

  const other = site.addCourse(algebraDraft, structuredClone(inReview) as object);
  await page.goto(`/en/admin/course-approvals/${other.id}`);
  await expect(button(page, w.action.approve)).toBeVisible();
  other.version++;
  other.working!.state = "returned";
  await button(page, w.action.approve).click();
  await expect(page.getByText(en.error.conflict.title)).toBeVisible();
  await expect(button(page, w.action.approve)).toHaveCount(0);
  await page.goto(`/en/admin/course-approvals/not-a-course`);
  await expect(page.getByText(en.error.notFound.title)).toBeVisible();
});

test("an article is written, previewed, published and brought back to an earlier version", async ({ page, site, signedInAs }) => {
  signedInAs("content");
  const t = en.content;
  await page.goto("/en/content/insights");
  await page.getByRole("link", { name: t.add.articles }).click();
  await expect(heading(page)).toBeFocused();
  await inEnglish(page, t.field.title).fill("First title");
  await field(page, w.address).fill("made-up-article");
  await inEnglish(page, t.field.body).fill("[Bad](//elsewhere.invalid)");
  await button(page, w.save).click();
  await expect(page.getByRole("group", { name: w.checkThese })).toContainText(w.badLink);
  await inEnglish(page, t.field.body).fill("Some words.");
  await button(page, w.save).click();
  await expect(heading(page)).toHaveText("First title");
  await expect(page).toHaveURL(/item=[0-9a-f-]{36}$/);
  await expect(page.getByText(w.previewUnready)).toBeVisible();

  await button(page, w.action.publish).click();
  await expect(page.getByRole("group", { name: w.missing })).toBeFocused();
  for (const name of [t.field.summary, t.field.byline]) await inEnglish(page, name).fill("Made-up words");
  for (const name of [t.field.title, t.field.summary, t.field.byline, t.field.body]) await inChinese(page, name).fill("虛構文字");
  await button(page, w.save).click();
  await expect(savedNow(page)).toBeVisible();
  await button(page, "Preview in Chinese").click();
  await expect(page.getByRole("article").getByRole("heading", { name: "虛構文字" })).toBeVisible();
  await button(page, w.action.publish).click();
  await button(page, w.action.publish).click();
  await expect(said(page, w.done.publish)).toBeVisible();
  await expect(field(page, w.address)).toHaveAttribute("readonly", "");

  await inEnglish(page, t.field.title).fill("Second title");
  await button(page, w.save).click();
  await expect(heading(page).first()).toHaveText("Second title");
  await button(page, "Restore version 1").click();
  await expect(heading(page).first()).toHaveText("First title");
  expect(site.content.at(-1)!.live!.number).toBe(1);
});

test("the order of the questions is saved, and a newer order is never lost", async ({ page, site, signedInAs }) => {
  signedInAs("content");
  const names = ["One", "Two", "Three"];
  for (const name of names) site.addContent("faqs", { ...contentDrafts.faqs, question: { en: name, "zh-HK": name } }, true);
  const order = () => site.content.filter(({ kind }) => kind === "faqs").map(({ live }) => "question" in live!.content && live!.content.question.en);
  await page.goto("/en/content/faqs");
  await page.getByRole("button", { name: "Move Three up" }).click();
  await page.getByRole("button", { name: "Move Three up" }).click();
  await button(page, en.content.saveOrder).click();
  await expect(said(page, en.content.orderSaved)).toBeVisible();
  expect(order()).toEqual(["Three", "One", "Two"]);

  await page.getByRole("button", { name: "Move One down" }).click();
  site.addContent("faqs", { ...contentDrafts.faqs, question: { en: "Four", "zh-HK": "四" } }, true);
  await button(page, en.content.saveOrder).click();
  await expect(said(page, en.content.orderChanged)).toBeVisible();
  await expect(page.getByRole("link", { name: "Four" })).toBeVisible();
  expect(order()).toEqual(["Three", "One", "Two", "Four"]);
});

test("a question moved while the order is being saved stays moved", async ({ page, site, signedInAs }) => {
  signedInAs("content");
  for (const name of ["One", "Two", "Three"]) {
    site.addContent("faqs", { ...contentDrafts.faqs, question: { en: name, "zh-HK": name } }, true);
  }
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/site-content/faqs/order", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/en/content/faqs");
  await page.getByRole("button", { name: "Move Three up" }).click();
  await button(page, en.content.saveOrder).click();
  await page.getByRole("button", { name: "Move Three up" }).click();
  release();
  await expect(said(page, en.content.orderSaved)).toBeVisible();
  await button(page, en.content.saveOrder).click();
  await expect(button(page, en.content.saveOrder)).toHaveCount(0);
  const order = site.content.filter(({ kind }) => kind === "faqs").map(({ live }) => "question" in live!.content && live!.content.question.en);
  expect(order).toEqual(["Three", "One", "Two"]);
});

test("a link to one item still opens it after signing in", async ({ page, site }) => {
  const { id } = site.addContent("faqs", contentDrafts.faqs);
  await page.goto(`/en/content/faqs?item=${id}`);
  await expect(page).toHaveURL(new RegExp(`/en/sign-in\\?next=.*${encodeURIComponent(`?item=${id}`)}$`));
});

test("legal pages say who may publish them, and new terms are accepted by everyone", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  const pageOf = (key: string) => site.content.find(({ working }) => "key" in working!.content && working!.content.key === key)!;
  const { about } = { about: contentDrafts.pages };
  for (const key of ["terms", "refunds"] as const) pageOf(key).working!.content = { ...about, key };
  await page.goto("/en/admin/website");
  await page.getByRole("link", { name: en.content.pageKey.terms }).click();
  site.identity.forgetConfirmations();
  await button(page, w.action.publish).click();
  // Said above the text, and again where it is confirmed.
  await expect(page.getByText(en.content.acceptedByAll)).toHaveCount(2);
  await button(page, w.action.publish).click();
  await prove(page);
  await expect(said(page, w.done.publish)).toBeVisible();
  expect(site.identity.terms.terms).toBe("1");
  await expect(button(page, w.action.withdraw)).toHaveCount(0);

  await page.goBack();
  await page.getByRole("link", { name: en.content.pageKey.refunds }).click();
  await expect(page.getByText(en.content.legal)).toBeVisible();
  await expect(page.getByText(en.content.acceptedByAll)).toHaveCount(0);
  site.identity.forgetConfirmations();
  await button(page, w.action.publish).click();
  await button(page, w.action.publish).click();
  await prove(page);
  await expect(said(page, w.done.publish)).toBeVisible();
});

test("a new course cannot promise live classes, and one that did can drop them", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  const course = await ownCourse(page, site, { ...algebraDraft, includes: ["liveClasses", "notes"] });
  await page.goto(`/en/tutor/course-builder/${course.id}`);
  const live = page.getByRole("checkbox", { name: en.course.includes.liveClasses });
  await expect(live).toBeChecked();
  await page.getByText(en.course.includes.liveClasses, { exact: true }).click();
  await expect(live).toHaveCount(0);
  await page.getByRole("button", { name: en.courseEditor.field.type }).click();
  await expect(page.getByRole("option", { name: en.course.type.crashCourse })).toBeVisible();
  await expect(page.getByRole("option", { name: en.course.type.liveWorkshop })).toHaveCount(0);
});

test("a review needs permission, and staff have no page for class dates", async ({ page, site, signedInAs }) => {
  signedInAs("content");
  expect((await page.goto("/en/content/upcoming-batches"))?.status()).toBe(404);
  const review = site.addContent("reviews", { ...contentDrafts.reviews, permission: "" });
  await page.goto(`/en/content/student-reviews?item=${review.id}`);
  await button(page, w.action.publish).click();
  await expect(page.getByRole("group", { name: w.missing })).toContainText(en.content.field.permission);
});

test("a subject is renamed and hidden, and a newer change is kept", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto("/en/admin/categories");
  await button(page, "Change Biology").click();
  await inEnglish(page, en.subjects.name).fill("Life science");
  await field(page, en.subjects.levels).fill("5\n5");
  await button(page, en.action.save).click();
  await expect(page.getByText(en.subjects.levelsWrong)).toBeVisible();
  await field(page, en.subjects.levels).fill("5**\n5*");
  await page.getByText(en.subjects.hidden, { exact: true }).click();
  await button(page, en.action.save).click();
  await expect(said(page, en.subjects.saved)).toBeVisible();
  const subject = site.subjects.find(({ key }) => key === "biology")!;
  expect(subject).toMatchObject({ hidden: true, resultLevels: ["5**", "5*"], name: { en: "Life science" } });

  await button(page, "Change Life science").click();
  subject.version++;
  await button(page, en.action.save).click();
  await expect(said(page, en.subjects.changedMeanwhile)).toBeVisible();
});

test("staff without the permission see no list and send no request", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  await page.goto("/en/tutor/course-builder");
  await expect(heading(page)).toHaveText(en.error.forbidden.title);
  expect(site.received.filter(({ path }) => path.startsWith("/managed-courses"))).toEqual([]);
  expect((await page.goto("/en/finance/website"))?.status()).toBe(404);
});

for (const [locale, words] of [["en", en], ["zh-HK", zh]] as const) {
  test(`every staff page fits a small phone and is accessible in ${locale}`, async ({ page, site, signedInAs }) => {
    test.slow();
    signedInAs("tutor", "admin", "content");
    const own = await ownCourse(page, site, algebraDraft);
    const blank = await ownCourse(page, site, emptyDraft, {
      working: { number: 1, state: "returned", publishAt: null, content: emptyDraft },
      history: [{ at: "2026-12-26T09:00:00Z", action: "return", number: 1, byName: null, note }],
    });
    const other = site.addCourse(algebraDraft, { working: { number: 1, state: "inReview", publishAt: null, content: algebraDraft } });
    const tutor = site.addContent("tutors", contentDrafts.tutors, true);
    await page.setViewportSize({ width: 320, height: 640 });
    const pages: [address: string, title: string][] = [
      ["tutor/course-builder", words.courseEditor.listTitle],
      [`tutor/course-builder/${own.id}`, algebraDraft.title[locale]],
      [`tutor/course-builder/${blank.id}`, emptyDraft.title["zh-HK"]],
      ["admin/courses", words.courseEditor.allTitle],
      ["admin/course-approvals", words.courseEditor.approvalsTitle],
      [`admin/course-approvals/${other.id}`, algebraDraft.title[locale]],
      ["admin/categories", words.subjects.title],
      ["admin/website", words.content.kind.pages],
      [`admin/tutors?item=${tutor.id}`, contentDrafts.tutors.name[locale]],
      ["content/student-reviews?item=new", words.content.add.reviews],
      ["content/faqs?item=new", words.content.add.faqs],
    ];
    for (const [address, title] of pages) {
      await page.goto(`/${locale}/${address}`);
      await expect(heading(page).first()).toHaveText(title);
      await expect(page.getByRole("status").filter({ hasText: words.a11y.loadingContent })).toHaveCount(0);
      await expectFits(page);
      await expectAccessible(page);
      if (address.endsWith(own.id)) {
        for (const tab of [words.courseEditor.tabs.text, words.courseEditor.tabs.outline, words.courseEditor.tabs.questions]) {
          await page.getByRole("tab", { name: tab }).click();
          await expectFits(page);
          await expectAccessible(page);
        }
      }
    }
  });
}
