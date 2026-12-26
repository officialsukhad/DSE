import type { Locale } from "../locales";
import { en, type Messages } from "./en";
import { zhHK } from "./zh-HK";

export type { Messages };

export const messages: Record<Locale, Messages> = { en, "zh-HK": zhHK };
