import { expect, it } from "vitest";
import { destinationPaths } from "./destination-paths";

it("gives each of the 81 destinations its own icon", () => {
  const paths = Object.values(destinationPaths);
  expect(paths).toHaveLength(81);
  expect(new Set(paths).size).toBe(81);
});
