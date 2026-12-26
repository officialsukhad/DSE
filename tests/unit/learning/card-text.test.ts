import { expect, it } from "vitest";
import { exampleMistake } from "../../support/learning-examples";
import { cardFromMistake, cardLength } from "../../../src/components/learning/card-text";
import { hongKongToday } from "../../../src/components/learning/time";

it("puts the question on the front and only the right answer on the back", () => {
  expect(cardFromMistake(exampleMistake)).toEqual({
    front: "Let \\(x^2 = 9\\) and \\(x > 0\\).\n\nFind \\(x\\).\n\nA. 9\nB. 3",
    back: "B. 3\n\n3 times 3 is 9.",
  });
});
it("never makes a side that is too long", () => {
  const { question } = exampleMistake;
  const long = [{ kind: "text" as const, text: "a".repeat(5000) }];
  expect(cardFromMistake({ question: { ...question, stem: long } }).front).toHaveLength(cardLength);
});
it("knows the day in Hong Kong, whatever the computer's zone", () => {
  expect(hongKongToday(Date.parse("2027-01-07T15:59:00Z"))).toBe("2027-01-07");
  expect(hongKongToday(Date.parse("2027-01-07T16:01:00Z"))).toBe("2027-01-08");
});
