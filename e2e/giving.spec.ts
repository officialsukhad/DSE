import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import { exampleIds } from "../tests/support/catalogue-examples";
import { commerceIds, exampleEnrolment, paidOrder } from "../tests/support/commerce-examples";
import { exampleGift, exampleGroup, exampleInvitation, exampleMember, exampleQuote, launchIds } from "../tests/support/launch-examples";
import type { LaunchServer } from "./support/launch-server";
import { button, choose, confirmHeld, field, heading } from "./support/identity-pages";
import { goodCode } from "./support/identity-server";
import { expectAccessible, expectFits, test } from "./support/site-test";

const g = en.giving;
const a = en.managedGroups;
const algebra = "/en/courses/example-algebra-s6";
const giving = `/en/student/purchases/for-others/${exampleIds.algebra}`;
const groupAddress = `/en/student/purchases/groups/${launchIds.group}`;
const said = (page: Page, text: string) => page.getByRole("main").getByRole("status").filter({ hasText: text });
/** Nothing answers at the payment company's made-up address, so this plays its page. */
const playPaymentCompany = (page: Page) => page.route("https://payments.example.invalid/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Made-up payment page</title>" }));
/** A course with places in classes cannot be given. */
function withoutClasses(site: LaunchServer) {
  const detail = site.detail;
  site.detail = (slug, locale) => {
    const course = detail(slug, locale);
    return course && { ...course, batches: [] };
  };
  site.enrolment = { ...exampleEnrolment, batches: [] };
}
const allOn = { subscriptions: false, referrals: false, gifts: true, groups: true, schoolLicences: true };

test("nothing mentions gifts, groups or licences while they are off", async ({ page, site, signedInAs }) => {
  withoutClasses(site);
  signedInAs("student");
  await page.goto(algebra);
  await expect(button(page, en.buying.addToCart)).toBeVisible();
  await expect.poll(() => site.requestsTo("GET /offer-options").length).toBe(1);
  await expect(page.getByRole("link", { name: en.buying.forOthers })).toHaveCount(0);
  await page.goto("/en/student/purchases");
  await expect(page.getByText(en.orders.none)).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(/gift|group/i);
  await page.goto("/en/student/my-courses");
  await expect(page.getByText(en.myCourses.none)).toBeVisible();
  await page.goto(giving);
  await expect(page.getByText(g.off)).toBeVisible();
  signedInAs("finance");
  await page.goto("/en/finance/group-orders");
  await expect(page.getByText(a.off)).toBeVisible();
  await expect(page.getByRole("link", { name: en.nav.groupOrders })).toHaveCount(0);
  for (const path of ["/gifts", "/course-groups", "/course-invitations", "/managed-groups"]) expect(site.requestsTo(`GET ${path}`)).toHaveLength(0);
});

test("a gift is paid for after its price and terms were seen, and again after they changed", async ({ page, site, signedInAs }) => {
  site.offerOptions = { ...allOn, groups: false, schoolLicences: false };
  withoutClasses(site);
  await playPaymentCompany(page);
  signedInAs("student");
  await page.goto(algebra);
  await page.getByRole("link", { name: en.buying.forOthers }).click();
  await expect(heading(page)).toHaveText(g.title);
  await button(page, g.seePrice).click();
  await expect(page.getByText(exampleQuote.terms)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: /^Pay/ }).click();
  await expect(page.getByText(g.agreeFirst)).toBeVisible();
  await expect(page.getByText(en.form.required)).toBeVisible();
  expect(site.requestsTo("POST /gifts")).toHaveLength(0);
  await field(page, g.email).fill([...site.identity.accounts.keys()][0]!);
  await page.getByText(g.agree, { exact: true }).click();
  await page.getByRole("button", { name: /^Pay/ }).click();
  await expect(page.getByText(g.ownEmail)).toBeVisible();

  await field(page, g.email).fill("friend@example.test");
  await page.getByRole("textbox", { name: g.message }).fill("Good luck!");
  site.quote = { ...exampleQuote, quote: "a-new-quote", eachCents: 70_000, totalCents: 70_000 };
  await page.getByRole("button", { name: /^Pay/ }).click();
  await expect(page.getByText(g.changed)).toBeVisible();
  // What was typed stays, but nobody has agreed to the new price.
  await expect(field(page, g.email)).toHaveValue("friend@example.test");
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await page.getByText(g.agree, { exact: true }).click();
  await page.getByRole("button", { name: /^Pay.*700/ }).click();
  await expect(page).toHaveURL(/payments\.example\.invalid/);
  const { body } = site.requestsTo("POST /gifts").at(-1)!;
  expect(body).toEqual({ quote: "a-new-quote", courseId: exampleQuote.course.id, email: "friend@example.test", message: "Good luck!", agreesToTerms: true });
});

test("a group buys places", async ({ page, site, signedInAs }) => {
  site.offerOptions = allOn;
  await playPaymentCompany(page);
  signedInAs("student");
  await page.goto(giving);
  await choose(page, g.forWhom, g.kinds.group);
  await field(page, g.places).fill("1");
  await button(page, g.seePrice).click();
  await expect(page.getByText("Enter 2 or more")).toBeVisible();
  await field(page, g.places).fill("5");
  await button(page, g.seePrice).click();
  await expect(page.getByText(/5 places at .*630.* each/)).toBeVisible();
  await field(page, g.groupName).fill("Example study group");
  await page.getByText(g.agree, { exact: true }).click();
  await page.getByRole("button", { name: /^Pay.*3,150/ }).click();
  await expect(page).toHaveURL(/payments\.example\.invalid/);
  expect(site.requestsTo("POST /course-groups").at(-1)!.body).toMatchObject({ places: 5, name: "Example study group" });
  site.refuseNext("POST /place-quotes", "ACTION_FORBIDDEN");
  await page.goto(giving);
  await button(page, g.seePrice).click();
  await expect(page.getByText(g.notThisCourse)).toBeVisible();
});

test("a gift nobody accepted is taken back", async ({ page, site, signedInAs }) => {
  site.offerOptions = allOn;
  site.gifts = [structuredClone(exampleGift)];
  signedInAs("student");
  await page.goto("/en/student/purchases");
  const gifts = page.getByRole("list", { name: g.gifts });
  await expect(gifts).toContainText("For friend@example.test");
  await expectAccessible(page);
  await gifts.getByRole("button").click();
  await gifts.getByRole("button", { name: g.cancelGift, exact: true }).click();
  await expect(said(page, g.giftCancelled)).toBeVisible();
  await expect(gifts).toContainText(g.giftStates.cancelled);
  await expect(gifts.getByRole("button")).toHaveCount(0);
});

test("who runs a group invites people, and never more than there are places", async ({ page, site, signedInAs }) => {
  site.offerOptions = allOn;
  site.groups = [{ ...structuredClone(exampleGroup), places: 3 }];
  site.members = [structuredClone(exampleMember)];
  signedInAs("student");
  await page.goto("/en/student/purchases");
  await page.getByRole("link", { name: exampleGroup.name }).click();
  await expect(heading(page)).toHaveText(exampleGroup.name);
  const emails = page.getByRole("textbox", { name: g.emails });
  await emails.fill("one@example.test, nobody");
  await button(page, g.sendInvitations).click();
  await expect(page.getByText("These are not emails: nobody")).toBeVisible();
  await emails.fill("one@example.test\ntwo@example.test\nthree@example.test");
  await button(page, g.sendInvitations).click();
  await expect(page.getByText("Not enough free places. 2 are left.")).toBeVisible();
  await expectAccessible(page);
  // The error goes while someone types, so the button does not move away as they press it.
  await emails.pressSequentially(" ");
  await expect(page.getByText("Not enough free places. 2 are left.")).toHaveCount(0);
  await emails.fill("one@example.test\ntwo@example.test\nONE@example.test");
  // The server knows of fewer free places than this page.
  site.refuseNext(`POST /course-groups/${launchIds.group}/members`, "VALIDATION_FAILED", { fields: [{ path: "emails", code: "OUT_OF_RANGE", min: 1, max: 1 }] });
  await button(page, g.sendInvitations).click();
  await expect(page.getByText("Not enough free places. 1 is left.")).toBeVisible();
  await expect(emails).toBeFocused();
  // Whoever paid gets no place in the group.
  site.refuseNext(`POST /course-groups/${launchIds.group}/members`, "VALIDATION_FAILED", { fields: [{ path: "emails", code: "INVALID_FORMAT" }] });
  await button(page, g.sendInvitations).click();
  await expect(page.getByText(g.ownPlace)).toBeVisible();
  await expect(emails).toBeFocused();
  // Another page took a place in between.
  site.refuseNext(`POST /course-groups/${launchIds.group}/members`, "ACTION_FORBIDDEN");
  await button(page, g.sendInvitations).click();
  await expect(page.getByText(en.shared.changedElsewhere)).toBeVisible();
  await button(page, g.sendInvitations).click();
  await expect(said(page, "2 people are invited.")).toBeVisible();
  await expect(emails).toHaveValue("");
  await expect(button(page, g.sendInvitations)).toBeDisabled();
  await button(page, `${g.remove}: one@example.test`).click();
  await button(page, g.remove).click();
  await expect(said(page, g.removed)).toBeVisible();
  await expect(page.getByText("2 of 3 places used")).toBeVisible();
});

test("a student accepts a course from someone else, once, and turns another down", async ({ page, site, signedInAs }) => {
  site.offerOptions = allOn;
  const school = { ...structuredClone(exampleInvitation), id: launchIds.member, kind: "school" as const, from: "Example School", message: null, accessDays: null, endsOn: "2027-08-31", alreadyHasIt: true, courses: [exampleInvitation.courses[0]!, { id: exampleIds.batch, title: { en: "Second title", "zh-HK": "第二個標題" } }] };
  site.invitations = [structuredClone(exampleInvitation), school];
  signedInAs("student");
  await page.goto("/en/student/my-courses");
  const list = page.getByRole("list", { name: g.invitations });
  await expect(list).toContainText("A gift from Test Student");
  await expect(list).toContainText("Example title, Second title");
  await expect(list).toContainText(g.alreadyHasIt);
  await expectAccessible(page);
  const path = `POST /course-invitations/${launchIds.invitation}/answer`;
  site.loseNext(path);
  const accept = button(page, `${g.accept}: Example title`);
  await accept.click();
  await expect(page.getByRole("alert").filter({ hasText: en.error.timeout.title })).toBeVisible();
  await accept.click();
  await expect(said(page, "Open now: Example title")).toBeVisible();
  const [first, again] = site.requestsTo(path);
  expect(again!.key).toBe(first!.key);
  await button(page, `${g.decline}: Example title, Second title`).click();
  await button(page, g.declineYes).click();
  await expect(said(page, g.declined)).toBeVisible();
  expect(site.invitations.map(({ state }) => state)).toEqual(["accepted", "declined"]);
});

test("an order for someone else does not lead the buyer to My Courses", async ({ page, site, signedInAs }) => {
  site.order = (locale) => ({ ...paidOrder(locale), purpose: "gift" });
  signedInAs("student");
  await page.goto(`/en/checkout/${commerceIds.order}`);
  await expect(page.getByText(en.payment.paidFor.gift)).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: en.payment.myCourses })).toHaveCount(0);
  await page.getByRole("link", { name: en.payment.seeOrder }).click();
  await expect(page.getByText(en.orders.forGift)).toBeVisible();
});

test("Finance adds a licence with the amounts that were agreed, and confirms the payment", async ({ page, site, signedInAs }) => {
  site.offerOptions = allOn;
  signedInAs("finance");
  await page.goto("/en/finance");
  await page.getByRole("link", { name: en.nav.groupOrders }).click();
  await expect(heading(page)).toHaveText(a.title);
  await button(page, a.addLicence).click();
  await button(page, a.saveLicence).click();
  await expect(page.getByText(en.form.required).first()).toBeVisible();
  await field(page, a.name).fill("Second School");
  const courses = page.getByRole("group", { name: a.courses });
  await courses.locator("label").nth(0).click();
  await courses.locator("label").nth(1).click();
  const amounts = page.getByRole("textbox", { name: /^Amount for all places/ });
  await expect(amounts).toHaveCount(2);
  await amounts.nth(0).fill("9000");
  await button(page, a.saveLicence).click();
  await expect(amounts.nth(1)).toHaveAttribute("aria-invalid", "true");
  await amounts.nth(1).fill("7000.50");
  await expect(page.getByText(/Together .*16,000\.50/)).toBeVisible();
  await field(page, a.places).fill("40");
  await field(page, a.startsOn).fill("2027-09-01");
  await field(page, a.endsOn).fill("2027-08-01");
  await field(page, a.agreement).fill("EX-2027-02");
  await field(page, a.contactEmail).fill("teacher@example.test");
  await field(page, a.reason).fill("Signed on 1 February.");
  await button(page, a.saveLicence).click();
  await expect(page.getByText(a.daysMisfit).first()).toBeVisible();
  await field(page, a.endsOn).fill("2028-08-31");
  await expectAccessible(page);
  await button(page, a.saveLicence).click();
  await field(page, en.identity.secondStepCode).fill(goodCode);
  await button(page, en.identity.continue).click();
  await expect(said(page, a.licenceAdded)).toBeVisible();
  const { body } = site.requestsTo("POST /managed-groups").at(-1)!;
  expect((body as { courses: { cents: number }[] }).courses.map(({ cents }) => cents)).toEqual([900_000, 700_050]);

  await button(page, `${a.confirmPayment}: Second School`).click();
  await field(page, a.bankReference).fill("FPS 123");
  await confirmHeld(page, a.confirmPayment);
  await expect(said(page, a.paymentConfirmed)).toBeVisible();
  await button(page, `${a.end}: Second School`).click();
  await field(page, a.reason).fill("The school asked for it.");
  await confirmHeld(page, a.end);
  await expect(said(page, a.ended)).toBeVisible();
  expect(site.managedGroups[0]!.group.state).toBe("ended");
});

test("these pages work in Chinese on a phone, and are refused to others", async ({ page, site, signedInAs }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  site.offerOptions = allOn;
  site.gifts = [structuredClone(exampleGift)];
  site.groups = [structuredClone(exampleGroup)];
  site.members = [structuredClone(exampleMember)];
  site.invitations = [structuredClone(exampleInvitation)];
  signedInAs("student");
  for (const [path, text] of [["purchases", zhHK.giving.groups], [`purchases/groups/${launchIds.group}`, zhHK.giving.membersHelp], [`purchases/for-others/${exampleIds.algebra}`, zhHK.giving.intro], ["my-courses", zhHK.giving.invitations]] as const) {
    await page.goto(`/zh-HK/student/${path}`);
    await expect(page.getByRole("main").getByText(text).first()).toBeVisible();
    await expect(page.getByRole("main").getByText(zhHK.a11y.loadingContent)).toHaveCount(0);
    await expectFits(page);
    await expectAccessible(page);
  }
  signedInAs("finance");
  await page.goto("/zh-HK/finance/group-orders");
  await button(page, zhHK.managedGroups.addLicence).click();
  await expect(page.getByRole("group", { name: zhHK.managedGroups.courses })).toBeVisible();
  await expectFits(page);
  await expectAccessible(page);
  signedInAs("support");
  expect((await page.goto("/en/support/group-orders"))!.status()).toBe(404);
  await page.goto(groupAddress);
  await expect(heading(page)).toHaveText(en.error.forbidden.title);
});
