import { describe, expect, it } from "vitest";
import { destinationPaths } from "../../../src/components/icons/destination-paths";
import {
  destinationPath,
  destinations,
  destinationsIn,
  inLocale,
  linkedPagePath,
  linkedPages,
  workspaceSegments,
  type Workspace,
} from "../../../src/contracts/routes";
import { en } from "../../../src/i18n/messages/en";

const workspaces = Object.keys(workspaceSegments) as Workspace[];

describe("menus", () => {
  it("has the same destinations as the icons, and wording for each", () => {
    expect(Object.keys(destinations).sort()).toEqual(Object.keys(destinationPaths).sort());
    expect(Object.keys(en.nav)).toEqual(expect.arrayContaining(Object.keys(destinations)));
    expect(Object.keys(en.workspace).sort()).toEqual([...workspaces].sort());
  });

  it("has as many entries in each menu as the reference demo", () => {
    const counts = Object.fromEntries(workspaces.map((name) => [name, destinationsIn(name).length]));
    expect(counts).toEqual({
      public: 10,
      student: 25,
      tutor: 18,
      admin: 29,
      finance: 8,
      marketing: 6,
      support: 5,
      parent: 10,
      content: 10,
      teachingAssistant: 9,
    });
  });
});

describe("addresses", () => {
  it.each([
    ["finance", "refunds", "/en/finance/refunds"],
    ["public", "home", "/en"],
    ["student", "home", "/en/student"],
    ["support", "supportTickets", "/en/support-desk/tickets"],
    ["teachingAssistant", "myCourses", "/en/teaching-assistant/my-courses"],
    // One catalogue for everyone. Admin has its own management page.
    ["public", "courses", "/en/courses"],
    ["student", "courses", "/en/courses"],
    ["parent", "courses", "/en/courses"],
    ["admin", "courses", "/en/admin/courses"],
    ["student", "helpCentre", "/en/help"],
    ["support", "helpCentre", "/en/support-desk/help"],
    ["public", "studentDashboard", "/en/student"],
  ] as const)("%s %s opens %s", (workspace, key, address) => {
    expect(destinationPath("en", workspace, key)).toBe(address);
  });

  it("refuses a destination that is not in the workspace", () => {
    expect(() => destinationPath("en", "student", "refunds")).toThrow("refunds is not in the student menu");
  });

  it("gives every page its own address", () => {
    const addresses = workspaces.flatMap((workspace) =>
      destinationsIn(workspace)
        .filter((key) => !sharesAPage(key, workspace))
        .map((key) => destinationPath("en", workspace, key)),
    );
    addresses.push(...Object.values(linkedPages).map(({ path }) => `/en${path}`));
    expect(addresses.filter((address, i) => addresses.indexOf(address) !== i)).toEqual([]);
  });

  it("fills in and escapes the parts of a linked page", () => {
    expect(linkedPagePath("zh-HK", "lesson", { courseSlug: "maths", lessonId: "a/b?c" })).toBe(
      "/zh-HK/student/my-courses/maths/lessons/a%2Fb%3Fc",
    );
    expect(linkedPagePath("en", "signIn")).toBe("/en/sign-in");
  });

  it.each(["", ".", ".."])("refuses %j as part of an address", (courseSlug) => {
    expect(() => linkedPagePath("en", "courseDetails", { courseSlug })).toThrow("needs a valid courseSlug");
  });
});

describe("changing language", () => {
  it.each([
    ["/en", "/zh-HK"],
    ["/en/courses?subject=maths&page=2#list", "/zh-HK/courses?subject=maths&page=2#list"],
    ["/en?next=/en/student", "/zh-HK?next=/en/student"],
    ["/zh-HK/student", "/zh-HK/student"],
  ])("%s becomes %s", (from, to) => {
    expect(inLocale(from, "zh-HK")).toBe(to);
  });

  it.each(["/", "/english/courses", "https://example.com/en", "//example.com/en"])("refuses %s", (path) => {
    expect(() => inLocale(path, "en")).toThrow("no language");
  });
});

/** True when the menu entry opens a page that belongs to another workspace. */
function sharesAPage(key: keyof typeof destinations, workspace: Workspace): boolean {
  const destination = destinations[key];
  return "opensIn" in destination && workspace in destination.opensIn;
}
