import { expect, test } from "vitest";
import { fitted, smallerPicture } from "./smaller-picture";

test("a large picture keeps its shape, and a small one its size", () => {
  expect(fitted(4800, 3600)).toEqual({ width: 2400, height: 1800 });
  expect(fitted(1000, 5000)).toEqual({ width: 480, height: 2400 });
  expect(fitted(800, 600)).toEqual({ width: 800, height: 600 });
  expect(fitted(100_000, 1)).toEqual({ width: 2400, height: 1 });
});

test("other files, and a browser that cannot do it, send the file itself", async () => {
  const photo = new File(["made-up"], "page.jpg", { type: "image/jpeg" });
  expect(await smallerPicture("studentWork", photo, "image/jpeg")).toBe(photo);
  expect(await smallerPicture("sitePicture", photo, "image/webp")).toBe(photo);
  expect(await smallerPicture("sitePicture", photo, "image/jpeg")).toBe(photo);
});
