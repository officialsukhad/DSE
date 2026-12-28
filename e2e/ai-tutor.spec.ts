import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleConversation } from "../tests/support/operations-examples";
import { button, choose, field } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const { ai, aiTutor: t } = en;
const tutorPage = "/en/student/ai-tutor";
const menuLink = (page: Page) => page.getByRole("link", { name: en.nav.aiTutor, exact: true });

test("while AI is off, no menu entry and no answer, and the page says where else to ask", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(tutorPage);
  await expect(page.getByText(t.off)).toBeVisible();
  await expect(page.getByRole("link", { name: t.toHelp })).toBeVisible();
  await expect(menuLink(page)).toHaveCount(0);
  await expect(button(page, t.send)).toHaveCount(0);
  await expectAccessible(page);
  expect(site.received.filter(({ path }) => path.startsWith("/ai-conversations"))).toHaveLength(0);
});

test("a student asks, opens the source, rates the answer, makes a card and deletes it all", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.turnAiOn();
  await page.goto(tutorPage);
  await expect(page.getByText(ai.isAi)).toBeVisible();
  await expect(page.getByText(ai.simulated)).toBeVisible();
  await expect(menuLink(page)).toBeVisible();
  await expect(page.getByText("3 questions left today.")).toBeVisible();
  await expectAccessible(page);
  await button(page, t.send).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await field(page, t.question).pressSequentially("W");
  await expect(page.getByText(en.form.required)).toHaveCount(0);
  await field(page, t.question).fill("Why are there two answers?");
  await button(page, t.send).click();
  await expect(page.getByText(t.subjectFirst)).toBeVisible();
  await choose(page, t.subject, "Mathematics");
  await choose(page, t.style, t.styles.hints);
  await button(page, t.send).click();
  await expect(page).toHaveURL(/conversation=/);
  const messages = page.getByRole("list", { name: /^Questions and answers/ });
  await expect(messages.getByText("A made-up answer from the stand-in.")).toBeVisible();
  await expect(messages.getByRole("link", { name: "Lesson: Example lesson, at 1:30" })).toHaveAttribute("href", /lessons\/.*\?at=90$/);
  await expect(page.getByText("2 questions left today.")).toBeVisible();
  expect(site.received.find(({ path }) => path.endsWith("/messages"))?.body).toMatchObject({ style: "hints", language: "en" });

  await button(page, t.rate.wrong).click();
  await expect(page.getByText(t.wrongThanks)).toBeVisible();
  await expect(button(page, t.rate.wrong)).toHaveAttribute("aria-pressed", "true");
  await button(page, t.cards).click();
  await expect(page.getByText("1 suggestion. Check it before you save it.", { exact: false })).toBeVisible();
  await button(page, en.cards.make).click();
  await expect(field(page, en.cards.back)).toHaveValue("A made-up back.");
  await button(page, en.cards.save).click();
  await expect(page.getByText(en.cards.made)).toBeVisible();
  await expectAccessible(page);

  await button(page, t.delete).click();
  await button(page, t.deleteYes).click();
  await expect(page.getByText(t.noEarlier)).toBeVisible();
  expect(site.conversations).toHaveLength(0);
});

test("a failed answer keeps the question over a change of language, and asking again asks once", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.turnAiOn();
  site.conversations = [{ ...structuredClone(exampleConversation), messages: [] }];
  const { id } = exampleConversation;
  await page.goto(`${tutorPage}?conversation=${id}`);
  site.loseNext(`POST /ai-conversations/${id}/messages`);
  await field(page, t.question).fill("What is a root?");
  await button(page, t.send).click();
  await expect(page.getByText(t.notCounted)).toBeVisible();
  await page.getByRole("link", { name: "繁體中文" }).click();
  await expect(field(page, zh.aiTutor.question)).toHaveValue("What is a root?");
  await button(page, zh.aiTutor.send).click();
  await expect(page.getByText("A made-up answer from the stand-in.")).toBeVisible();
  await expect(field(page, zh.aiTutor.question)).toHaveValue("");
  expect(site.conversations[0]!.messages).toHaveLength(2);
});

test("busy, the limit, an open test, no source, and danger each say what to do", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.turnAiOn();
  site.aiOptions.tutor.state = "busy";
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/zh-HK/student/ai-tutor");
  await expect(page.getByText(zh.ai.busy)).toBeVisible();
  await expect(button(page, zh.aiTutor.send)).toBeDisabled();
  await expectFits(page);
  site.aiOptions.tutor.state = "limitReached";
  await page.goto(tutorPage);
  await expect(page.getByText("You can go on from 6 Jan 2027, 12:00 am.", { exact: false })).toBeVisible();
  site.aiOptions.tutor.state = "ready";
  site.aiOptions.isPausedForTest = true;
  await page.reload();
  await expect(page.getByText(ai.paused)).toBeVisible();
  await expect(button(page, t.send)).toBeDisabled();

  site.aiOptions.isPausedForTest = false;
  site.conversations = [structuredClone(exampleConversation)];
  await page.goto(`${tutorPage}?conversation=${exampleConversation.id}`);
  site.nextAnswer = { outcome: "noSource", sources: [], text: "<b>Not covered</b>" };
  await field(page, t.question).fill("Who won?");
  await button(page, t.send).click();
  await expect(page.getByText("<b>Not covered</b>")).toBeVisible();
  await expect(page.getByRole("link", { name: t.askPerson })).toBeVisible();
  site.nextAnswer = { outcome: "safety", sources: [], text: "Please talk to someone now." };
  await field(page, t.question).fill("I feel bad.");
  await button(page, t.send).click();
  await expect(page.getByRole("link", { name: t.call18111 })).toHaveAttribute("href", "tel:18111");
  await expectAccessible(page);
});

test("a question starts from a lesson, and someone else's conversation does not open", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.turnAiOn();
  const { place } = exampleConversation;
  if (place.kind !== "lesson") throw new Error("The example is about a lesson");
  await page.goto(`/en/student/my-courses/${place.courseId}/lessons/${place.lessonId}`);
  await page.getByRole("link", { name: t.ask }).click();
  await expect(page.getByText(t.about.lesson)).toBeVisible();
  await field(page, t.question).fill("Why?");
  await button(page, t.send).click();
  await expect(page).toHaveURL(/conversation=/);
  expect(site.conversations[0]!.place).toMatchObject({ kind: "lesson", lessonId: place.lessonId });
  await page.goto(`${tutorPage}?conversation=00000000-0000-4000-8000-000000009999`);
  await expect(page.getByText(t.gone)).toBeVisible();
});
