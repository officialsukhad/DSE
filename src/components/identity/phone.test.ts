import { expect, it } from "vitest";
import { phoneSchema } from "../../contracts/identity";
import { internationalPhone, isPlausiblePhone, phoneRegions, splitPhone } from "./phone";

it.each([
  ["HK", "0000 0000", "+85200000000"],
  ["HK", "００００-００００", "+85200000000"],
  ["HK", "852 0000 0000", "+85200000000"],
  ["HK", "+852 0000 0000", "+85200000000"],
  ["HK", "0044 7000 000000", "+447000000000"],
  ["GB", "07000 000000", "+447000000000"],
  ["IT", "06 0000 0000", "+390600000000"],
  ["US", "1 (555) 000-0000", "+15550000000"],
  ["JM", "876 000 0000", "+18760000000"],
  ["JM", "000 0000", "+18760000000"],
  ["RU", "8 900 000-00-00", "+79000000000"],
])("%s %s becomes %s", (region, typed, expected) => {
  expect(internationalPhone(region, typed)).toBe(expected);
  expect(phoneSchema.safeParse(expected).success).toBe(true);
});

it("stays empty when nothing was typed, so the field asks for it", () => {
  expect(internationalPhone("HK", "  ")).toBe("");
});

it("keeps letters, so that the contract refuses them", () => {
  expect(phoneSchema.safeParse(internationalPhone("HK", "0000 000a")).success).toBe(false);
});

it("notices a Hong Kong number with a digit missing or added", () => {
  expect(isPlausiblePhone("+85200000000")).toBe(true);
  expect(isPlausiblePhone("+8520000000")).toBe(false);
  expect(isPlausiblePhone("+852000000000")).toBe(false);
  expect(isPlausiblePhone("+447000000000")).toBe(true);
});

it.each(["en", "zh-HK"] as const)("lists every place once in %s, with Hong Kong first", (locale) => {
  const regions = phoneRegions(locale);
  expect(regions[0]?.id).toBe("HK");
  expect(new Set(regions.map(({ id }) => id)).size).toBe(regions.length);
  for (const { id, label } of regions) {
    expect(label).toMatch(/\(\+[1-9]\d{0,3}\)$/);
    // The browser knows the name, so the list never shows a bare code.
    expect(label.startsWith(`${id} `), id).toBe(false);
  }
});

it("shows a saved number so that saving it again changes nothing", () => {
  expect(splitPhone("+85200000000")).toEqual({ phoneRegion: "HK", phoneNumber: "00000000" });
  expect(splitPhone("+18760000000")).toEqual({ phoneRegion: "JM", phoneNumber: "0000000" });
  for (const { id } of phoneRegions("en")) {
    const saved = internationalPhone(id, "2000000");
    const { phoneRegion, phoneNumber } = splitPhone(saved);
    expect(internationalPhone(phoneRegion, phoneNumber)).toBe(saved);
  }
});
