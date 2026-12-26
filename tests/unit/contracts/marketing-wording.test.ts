import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { currentMarketingWording, marketingWordings } from "../../../src/contracts/marketing-wording";
import { marketingShownSchema } from "../../../src/contracts/identity";
import { en } from "../../../src/i18n/messages/en";
import { zhHK as zh } from "../../../src/i18n/messages/zh-HK";

const shown = {
  registration: { en: en.identity, "zh-HK": zh.identity },
  account: { en: en.account, "zh-HK": zh.account },
};

/** Add a line for each new entry. Never change one, because people agreed to that text. */
const kept = {
  "registration-1": "0923aa8ae66fe345b78815d5779a6019ae9ed71f2e7eeb741d9a90274646ecd6",
  "account-1": "0af274b179fb358d0044eb093802b0a948993169bfc9e585facedb2a327ebb9a",
};

describe("the texts about news and offers", () => {
  it.each(["registration", "account"] as const)("on the %s page are the newest ones kept", (page) => {
    const newest = Object.keys(marketingWordings).filter((name) => name.startsWith(`${page}-`)).at(-1);
    expect(currentMarketingWording[page]).toBe(newest);
    expect(marketingShownSchema(page).safeParse({ wording: newest, language: "en" }).success).toBe(true);
    const { en: english, "zh-HK": chinese } = shown[page];
    expect(marketingWordings[newest!]).toEqual({
      label: { en: english.marketing, "zh-HK": chinese.marketing },
      use: { en: english.marketingUse, "zh-HK": chinese.marketingUse },
    });
  });

  it("never change once people have seen them", () => {
    const hashes = Object.entries(marketingWordings).map(([name, wording]) => [name, createHash("sha256").update(JSON.stringify(wording)).digest("hex")]);
    expect(Object.fromEntries(hashes)).toEqual(kept);
  });
});
