import { expect, it } from "vitest";
import { destinationsIn } from "../../contracts/routes";
import { messages } from "../../i18n/messages";
import { menuEntries } from "./menu-entries";

const all = (workspace: "student" | "finance" | "public") =>
  menuEntries("zh-HK", messages["zh-HK"], workspace, destinationsIn(workspace)).flatMap(({ entries }) => entries);

it("uses each workspace's own names and addresses", () => {
  expect(all("finance")[0]).toEqual({ key: "home", label: "概覽", href: "/zh-HK/finance" });
  expect(all("student").find(({ key }) => key === "courses")).toEqual({
    key: "courses",
    label: "探索課程",
    href: "/zh-HK/courses",
  });
  expect(all("public")[0]?.label).toBe("首頁");
});

it("leaves out pages and headings that do not exist yet", () => {
  expect(menuEntries("en", messages.en, "student", ["flashcards"])).toEqual([
    {
      heading: "Learning tools",
      entries: [{ key: "flashcards", label: "Flashcards", href: "/en/student/flashcards" }],
    },
  ]);
});
