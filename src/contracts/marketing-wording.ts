import type { Locale } from "../i18n/locales";

interface MarketingWording {
  /** Beside the checkbox or switch. */
  readonly label: Record<Locale, string>;
  /** What we use, and what for. */
  readonly use: Record<Locale, string>;
}

/**
 * Every text about news and offers that a page has shown. Saved choices point to these, so never edit or remove one.
 * To change a text on a page, add an entry with the next number, and name it in `currentMarketingWording`.
 */
export const marketingWordings: Readonly<Record<string, MarketingWording>> = {
  "registration-1": {
    label: {
      en: "Send me news and offers (optional)",
      "zh-HK": "向我發送最新消息及優惠（選填）",
    },
    use: {
      en: "If you tick this, we use your name and email to tell you about DSE Celestial courses, study material and offers. We don't do this unless you agree, and you can stop it at any time in your account, for free.",
      "zh-HK": "如你勾選此項，我們會使用你的姓名及電郵，向你介紹 DSE Celestial 的課程、學習材料及優惠。未經你同意，我們不會這樣做。你可以隨時在帳戶中免費停止接收。",
    },
  },
  "account-1": {
    label: {
      en: "Send me news and offers",
      "zh-HK": "向我發送最新消息及優惠",
    },
    use: {
      en: "While this is on, we use your name and email to tell you about DSE Celestial courses, study material and offers. Turn it off at any time, for free. You still get emails about your account and purchases.",
      "zh-HK": "啟用後，我們會使用你的姓名及電郵，向你介紹 DSE Celestial 的課程、學習材料及優惠。你可以隨時免費關閉。有關帳戶及購買的電郵仍會照常發送。",
    },
  },
};

/** The text that each page shows now, to send as `marketingShown.wording`. A test compares it with the page. */
export const currentMarketingWording = { registration: "registration-1", account: "account-1" } as const;
