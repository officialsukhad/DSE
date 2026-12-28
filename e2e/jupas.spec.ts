import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { button, choose, confirmHeld, field, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const j = en.jupas;
const d = en.jupasData;
const said = (page: Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words });

test("a student chooses programmes, tries grades and sees how the score is counted", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/jupas");
  await expect(heading(page)).toHaveText(j.title);
  const programmes = page.getByRole("list", { name: j.programmes }).getByRole("listitem");
  await expect(programmes).toHaveCount(2);
  await expectAccessible(page);
  await button(page, `${j.addChoice}: JS0002 Example Design`).click();
  await expect(said(page, "JS0002 is the last of your choices now.")).toBeVisible();
  await choose(page, j.area, j.areas.design);
  await expect(programmes).toHaveCount(1);

  await programmes.getByRole("link").click();
  await expect(page.getByText(j.noRule)).toBeVisible();
  await page.goto("/en/student/jupas/JS0001");
  await expect(page.getByText(j.noPromise)).toBeVisible();
  await expect(page.getByRole("region", { name: j.rule })).toContainText(/Points for each level/);
  await expectAccessible(page);
  await button(page, new RegExp(`^${j.addChoice}`) as unknown as string).click();
  await expect(said(page, /JS0001/)).toBeVisible();
  expect(site.jupasPlan.choices).toEqual(["JS0002", "JS0001"]);

  await page.goto("/en/student/jupas");
  await page.getByRole("tab", { name: j.choices }).click();
  await expect(page.getByText(j.needsScenario)).toBeVisible();
  await page.getByRole("tab", { name: j.grades }).click();
  await button(page, j.newScenario).click();
  await field(page, j.scenarioName).fill("What I hope for");
  // Its button to remove it has the same name in it, so the first one is the level.
  await page.getByRole("button", { name: j.subjects.english }).first().click();
  await page.getByRole("option", { name: "5*", exact: true }).click();
  await choose(page, j.addSubject, j.subjects.appliedLearning);
  await button(page, j.saveScenario).click();
  await expect(field(page, j.subjects.appliedLearning)).toBeFocused();
  await field(page, j.subjects.appliedLearning).fill("Film making");
  await expectAccessible(page);
  await button(page, j.saveScenario).click();
  await expect(said(page, j.scenarioSaved)).toBeVisible();

  await page.getByRole("tab", { name: j.choices }).click();
  await button(page, j.compareNow).click();
  const results = page.getByRole("list", { name: j.results }).getByRole("listitem");
  await expect(results.filter({ hasText: "JS0001" }).first()).toContainText("22.05 of at most 42.5");
  await expect(results.filter({ hasText: "JS0002" }).first()).toContainText(j.noScore);
  await expect(page.getByText(j.meaning)).toBeVisible();
  await expect(page.getByText(/Not counted: Film making/).first()).toBeVisible();
  await expectAccessible(page);
  await button(page, "Move JS0001 up").click();
  await expect.poll(() => site.jupasPlan.choices).toEqual(["JS0001", "JS0002"]);

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/zh-HK/student/jupas");
  await expect(heading(page)).toHaveText(zh.jupas.title);
  await expectFits(page);
  await page.getByRole("tab", { name: zh.jupas.checklist }).click();
  await page.getByText(zh.jupas.tasks.fee).click();
  await expect(said(page, "已完成 1 項")).toBeVisible();
  await expectFits(page);
});

test("a plan that changed on another device is read again, and without checked data nothing is made up", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/jupas");
  await expect(page.getByRole("list", { name: j.programmes })).toBeVisible();
  site.jupasPlan = { ...site.jupasPlan, version: 7, choices: ["JS0001"] };
  await button(page, `${j.addChoice}: JS0002 Example Design`).click();
  await expect(page.getByText(j.changedElsewhere)).toBeVisible();
  await expect(button(page, `${j.takeOut}: JS0001 Example Programme`).or(page.getByRole("button", { name: new RegExp(`${j.takeOut}: JS0001`) }))).toBeVisible();
  await button(page, `${j.addChoice}: JS0002 Example Design`).click();
  await expect.poll(() => site.jupasPlan.choices).toEqual(["JS0001", "JS0002"]);

  site.isJupasPublished = false;
  await page.reload();
  await expect(page.getByText(j.noData)).toBeVisible();
  await expect(page.getByRole("link", { name: j.official }).first()).toHaveAttribute("href", "https://www.jupas.edu.hk/");
  await page.goto("/en/student/jupas/JS0001");
  await expect(page.getByText(j.programmeGone)).toBeVisible();
});

test("a content editor adds a programme and tries its rule, and another person publishes the data", async ({ page, site, signedInAs }) => {
  signedInAs("content");
  await page.goto("/en/content/reference-data");
  await button(page, d.newRelease).click();
  await choose(page, en.releases.year, "2028");
  await button(page, d.newRelease).click();
  await expect(heading(page)).toHaveText(/JUPAS data 2028/);
  await button(page, `${d.change}: JS0002`).click();
  await field(page, d.titleEn).fill("Example Design and Making");
  await page.getByText(d.hasRule).click();
  await field(page, "Level 5").fill("7");
  await button(page, d.addStep).click();
  await field(page, d.best).fill("5");
  await page.getByRole("group", { name: `${d.steps} 1` }).getByLabel(d.times).fill("1,5");
  await expectAccessible(page);
  await button(page, d.save).click();
  await expect(page.getByRole("group", { name: `${d.steps} 1` }).getByLabel(d.times)).toBeFocused();
  await page.getByRole("group", { name: `${d.steps} 1` }).getByLabel(d.times).fill("1.5");
  await button(page, d.save).click();
  await expect(said(page, "JS0002 is saved.")).toBeVisible();
  expect(site.programmes[1]).toMatchObject({ revision: 2, title: { en: "Example Design and Making" }, scoreRule: { points: { "5": 700 }, steps: [{ count: 5, subjects: [], weight: 150 }] } });

  await button(page, `${d.change}: JS0001`).click();
  await button(page, d.tryNow).click();
  await expect(page.getByText("22.05 of at most 42.5")).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(en.releases.action.publish) })).toHaveCount(0);

  await button(page, `${d.removeProgramme}: JS0001`).click();
  await confirmHeld(page, d.removeProgramme);
  await expect(said(page, "JS0001 is taken out of this draft.")).toBeVisible();
  expect(site.programmes.map(({ code }) => code)).toEqual(["JS0002"]);
});

test("the second person reads the rule and publishes", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  const { exampleJupasRelease } = await import("../tests/support/operations-examples");
  site.jupasReleases = [{ ...structuredClone(exampleJupasRelease), state: "inReview", canEdit: false, actions: ["publish", "return"] }];
  await page.goto(`/en/admin/reference-data/jupas/${exampleJupasRelease.id}`);
  await button(page, `${d.look}: JS0001`).click();
  await expect(page.getByText(/Points for each level/)).toBeVisible();
  await expect(button(page, d.save)).toHaveCount(0);
  await expectAccessible(page);
  await button(page, en.releases.action.publish).click();
  await confirmHeld(page, en.releases.action.publish);
  await expect(said(page, en.releases.done.publish)).toBeVisible();
  expect(site.jupasReleases[0]!.state).toBe("published");
});
