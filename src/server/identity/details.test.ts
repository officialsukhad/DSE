import { describe, expect, it } from "vitest";
import { checkDetails, displayName, partlyHidden } from "./details";

const person = { firstName: "Tai Man", lastName: "Chan", phone: "+85200000000" };
const wrongFields = (changes: Partial<typeof person>) => checkDetails({ ...person, ...changes }).map(({ path }) => path);

describe("details", () => {
  it.each([{}, { firstName: "大文", lastName: "陳" }, { firstName: "O’Brien-Smith" }, { firstName: "نور" }, { phone: "+447700900123" }])(
    "accepts %o",
    (changes) => expect(wrongFields(changes)).toEqual([]),
  );

  it.each([
    [{ firstName: "\u200B" }, "firstName"],
    [{ firstName: "\u3164\u2060" }, "firstName"],
    [{ lastName: "..." }, "lastName"],
    [{ lastName: "\u202Enahc" }, "lastName"],
    [{ lastName: "Chan\u2067" }, "lastName"],
    [{ phone: "+99912345678" }, "phone"],
    [{ phone: "+852123" }, "phone"],
    [{ phone: "+8520000000000" }, "phone"],
  ])("refuses %o", (changes, field) => expect(wrongFields(changes)).toEqual([field]));

  it("shows a name in the order its owner chose, without a space in Chinese", () => {
    expect(displayName(person, "firstNameFirst")).toBe("Tai Man Chan");
    expect(displayName(person, "lastNameFirst")).toBe("Chan Tai Man");
    expect(displayName({ firstName: "大文", lastName: "陳" }, "lastNameFirst")).toBe("陳大文");
    expect(displayName({ firstName: "大文", lastName: "Chan" }, "firstNameFirst")).toBe("大文 Chan");
    expect(displayName({ firstName: "Suharto", lastName: null }, "lastNameFirst")).toBe("Suharto");
  });

  it("hides most of an email or phone", () => {
    expect(partlyHidden("chan@example.invalid")).toBe("c•••@example.invalid");
    expect(partlyHidden("+85200000012")).toBe("+852 •••• 12");
  });
});
