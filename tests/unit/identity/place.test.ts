import { describe, expect, it, vi } from "vitest";
import { viewerSchema, type SignInStep, type Viewer } from "../../../src/contracts/viewer";
import { testUsers, type TestUser } from "../../support/test-users";
import { placeFor, safeNext, withNext } from "../../../src/components/identity/place";

function viewerOf({ email, ...viewer }: TestUser, nextStep?: SignInStep): Viewer {
  expect(email).toMatch(/@example\.invalid$/);
  return viewerSchema.parse(nextStep ? { ...viewer, nextStep } : viewer);
}

describe("the page to return to", () => {
  it.each([
    ["/en/student?tab=2#top", "/zh-HK/student?tab=2#top"],
    ["/zh-HK", "/zh-HK"],
    ["/en/register-interest", "/zh-HK/register-interest"],
  ])("accepts %s in the language in use", (next, expected) => {
    expect(safeNext(next, "zh-HK")).toBe(expected);
  });

  it.each([
    null,
    "",
    "en/student",
    "https://example.com/en",
    "//example.com/en",
    "/\\example.com/en",
    "\\\\example.com/en",
    "/\t/example.com/en",
    "/en/..//example.com",
    "/en/../api/v1/viewer",
    "/api/v1/auth/sign-out",
    "/fr/student",
    "javascript:alert(1)",
    "/en/sign-in",
    "/en/sign-in/",
    "/en/sign-in?next=/en/student",
    "/en/complete-profile",
  ])("ignores %j", (next) => {
    expect(safeNext(next, "en")).toBeNull();
  });

  it("works in browsers without URL.parse, such as Safari before 18", () => {
    const parse = vi.spyOn(URL, "parse").mockImplementation(() => {
      throw new TypeError("URL.parse is not a function");
    });
    expect(safeNext("/en/courses", "en")).toBe("/en/courses");
    expect(safeNext("//[", "en")).toBeNull();
    parse.mockRestore();
  });

  it("travels inside the address of the next page", () => {
    expect(withNext("/en/register", "/en/student?a=1&b=2")).toBe("/en/register?next=%2Fen%2Fstudent%3Fa%3D1%26b%3D2");
    expect(withNext("/en/register", null)).toBe("/en/register");
  });
});

describe("where a person belongs", () => {
  it.each([
    ["verifyEmail", "signIn"],
    ["setUpSecondStep", "signIn"],
    ["secondStep", "signIn"],
    ["acceptTerms", "completeProfile"],
    ["confirmDetails", "completeProfile"],
    ["verifyPhone", "completeProfile"],
  ] as const)("%s is on %s", (step, page) => {
    expect(placeFor(viewerOf(testUsers.unfinishedProfile, step), "en", null).page).toBe(page);
  });

  it("is sign-in when signed out, keeping the page to return to", () => {
    expect(placeFor(null, "en", "/en/student")).toEqual({ page: "signIn", href: "/en/sign-in?next=%2Fen%2Fstudent" });
  });

  it("is the page to return to, the first workspace, or the account when there is none", () => {
    const student = viewerOf(testUsers.student);
    expect(placeFor(student, "en", "/en/student")).toEqual({ page: null, href: "/en/student" });
    expect(placeFor(student, "zh-HK", null)).toEqual({ page: null, href: "/zh-HK/student" });
    expect(placeFor(viewerOf(testUsers.tutorAndContent), "en", null).href).toBe("/en/tutor");
    expect(placeFor(viewerOf(testUsers.noWorkspace), "en", null).href).toBe("/en/account");
  });
});
