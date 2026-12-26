import type { Locale } from "../locales";

/** The words of the last error page. Every page loads them, so they are apart from the rest, which is large. A test keeps them the same. */
export const crash: Record<Locale, { title: string; message: string; tryAgain: string }> = {
  en: { title: "Something went wrong", message: "Try again. If it keeps happening, contact support.", tryAgain: "Try again" },
  "zh-HK": { title: "發生錯誤", message: "請再試一次。如問題持續，請聯絡客服。", tryAgain: "重試" },
};
