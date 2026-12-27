import { expect, it } from "vitest";
import { destinationPaths } from "./destination-paths";

it("gives each of the 78 destinations its own icon", () => {
  const paths = Object.values(destinationPaths);
  expect(paths).toHaveLength(78);
  expect(new Set(paths).size).toBe(78);
});
