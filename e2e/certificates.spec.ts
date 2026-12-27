import { expect } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleIds } from "../tests/support/catalogue-examples";
import { exampleCertificate } from "../tests/support/operations-examples";
import { button, confirmHeld, field, heading, proveIdentity } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const c = en.certificates;
const check = en.certificateCheck;
const managed = en.managedCertificates;

test("a student gets a certificate for a finished course and can print it", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.finishedCourses = [{ courseId: exampleIds.algebra, title: { en: "Algebra", "zh-HK": "代數" } }];
  await page.goto("/en/student/certificates");
  await expect(heading(page)).toHaveText(c.title);
  await expect(page.getByText(c.achievement.tenMistakesResolved)).toBeVisible();
  await expect(page.getByText("1 of 10")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: `${c.get}: Algebra` }).click();
  await expect(heading(page)).toHaveText(c.one);
  const paper = page.getByRole("article");
  await expect(paper).toContainText("Test Student");
  await expect(paper).toContainText("代數");
  await expect(paper).toContainText("WXYZ-2345-6789");
  await expect(paper).toContainText(c.paper.noGrade);
  await expect(paper).toContainText(zh.certificates.paper.noGrade);
  await expectAccessible(page);
  await page.emulateMedia({ media: "print" });
  await expect(paper).toBeVisible();
  await expect(button(page, c.print)).toBeHidden();
  await page.emulateMedia({ media: null });
  await page.goto("/en/student/certificates/00000000-0000-4000-8000-000000000001");
  await expect(page.getByText(c.notFound)).toBeVisible();
});

test("a course that is not finished gives none, and the page says why", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.finishedCourses = [{ courseId: exampleIds.algebra, title: { en: "Algebra", "zh-HK": "代數" } }];
  await page.goto("/en/student/certificates");
  await expect(page.getByRole("button", { name: `${c.get}: Algebra` })).toBeVisible();
  site.finishedCourses = [];
  await page.getByRole("button", { name: `${c.get}: Algebra` }).click();
  await expect(page.getByText(c.notFinished)).toBeVisible();
  expect(site.certificates).toHaveLength(1);
});

test("anyone with the code can check a certificate, and a wrong code is told apart", async ({ page }) => {
  await page.goto(`/en/certificates/${exampleCertificate.code.toLowerCase()}`);
  await expect(heading(page)).toHaveText(check.title);
  await expect(page.getByText("Test Student has finished every lesson of the course Example title.")).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  await expectAccessible(page);
  for (const code of ["ABCD-EFGH-9999", "anything"]) {
    await page.goto(`/en/certificates/${code}`);
    await expect(page.getByText(check.unknown)).toBeVisible();
  }
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/zh-HK/certificates/${exampleCertificate.code}`);
  await expect(page.getByText(zh.certificateCheck.valid, { exact: true })).toBeVisible();
  await expectFits(page);
});

test("a Super admin revokes one with a reason and the password, and the check page says so", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  site.identity.forgetConfirmations();
  await page.goto("/en/admin/students");
  await page.getByRole("tab", { name: managed.title }).click();
  await page.getByRole("button", { name: `${managed.revoke}: Test Student, ${exampleCertificate.code}` }).click();
  await field(page, managed.reason).fill("Issued by mistake.");
  await expectAccessible(page);
  await confirmHeld(page, managed.revoke);
  await expect(page.getByText(en.error.passwordRequired.title)).toBeVisible();
  expect(site.certificates[0]!.state).toBe("valid");
  await proveIdentity(page);
  await expect(page.getByRole("status").filter({ hasText: "is revoked" })).toBeVisible();
  await expect(page.getByText("Reason: Issued by mistake.")).toBeVisible();
  await page.goto(`/en/certificates/${exampleCertificate.code}`);
  await expect(page.getByText(/was revoked on/)).toBeVisible();
  await expect(page.getByText("Test Student")).toHaveCount(0);
});
