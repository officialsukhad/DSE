import { describe, expect, it } from "vitest";
import { hasContactDetails, isGoodPseudonym, withoutContactDetails } from "./words";

describe("what waits for a moderator", () => {
  it.each([
    "Call me on 9123 4567", "call 9123-4567 now", "+852 9123 4567", "85291234567", "＋852 ９１２３ ４５６７", "9.1.2.3.4.5.6.7", "9\u200B123\u200B4567", "+44 20 7946 0958",
    "write to someone@example.com", "my WhatsApp is on", "加我微信", "add me: IG: quietpanda", "we talk on Signal",
    "https://a.example https://b.example www.c.example",
  ])("is %s", (text) => expect(hasContactDetails(text)).toBe(true));

  it.each([
    "The answer is 12345678", "See 2027-01-05 and the plan for 2027-2028", "x = 3.14159", "A signal passes through the circuit", "In 1997, 2008 and 2019", "https://example.com and https://example.org",
    "Is 25,000,000 J right?", "Big numbers", "同學們點樣溫習？",
  ])("is not %s", (text) => expect(hasContactDetails(text)).toBe(false));
});

describe("a name", () => {
  it.each(["QuietPanda", "安靜熊貓", "Panda 27"])("can be %s", (name) => expect(isGoodPseudonym(name)).toBe(true));
  it.each(["DSE Celestial", "Site Admin", "官方客服", "Ｍoderator", "91234567", "me@example.com", "...", "Quiet\u200BPanda", "a\u202Ebc"])("cannot be %s", (name) => expect(isGoodPseudonym(name)).toBe(false));
});

describe("what goes to a company", () => {
  it.each([
    ["Write to someone@example.com or +852 9123 4567, please", "Write to […] or […], please"],
    ["電話９１２３ ４５６７，謝謝", "電話[…],謝謝"],
    ["What is 12345678 ÷ 2？", "What is 12345678 ÷ 2？"],
  ])("holds no address and no phone: %s", (typed, sent) => expect(withoutContactDetails(typed)).toBe(sent));
});
