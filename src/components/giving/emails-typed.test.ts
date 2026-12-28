import { expect, test } from "vitest";
import { emailsTyped } from "./emails-typed";

test("a pasted list becomes emails, once each, and says which are wrong", () => {
  expect(emailsTyped("a@example.test\nb@example.test, A@example.test；c@example.test\n\n")).toEqual({ emails: ["a@example.test", "b@example.test", "c@example.test"], wrong: [] });
  expect(emailsTyped("a@example.test nobody, x@")).toEqual({ emails: ["a@example.test"], wrong: ["nobody", "x@"] });
  expect(emailsTyped("  \n")).toEqual({ emails: [], wrong: [] });
});
