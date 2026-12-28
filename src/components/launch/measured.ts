import { useLocale, useTranslations } from "next-intl";
import { measures, type MeasureKey, type measureUnits } from "../../contracts/monitoring";
import { shownCents } from "../commerce/money";
import { centsTyped, wholeNumber } from "../operations/errors";

type Unit = (typeof measureUnits)[number];
const isHundredth = (unit: Unit) => unit === "cents" || unit === "hundredthsOfPercent";

/** A figure with its unit, as people read it. */
export function useMeasured() {
  const t = useTranslations("siteHealth");
  const locale = useLocale();
  return (key: MeasureKey, value: number) => {
    const { unit } = measures[key];
    if (unit === "cents") return shownCents(locale, value);
    if (unit === "hundredthsOfPercent") return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(value / 10_000);
    const shown = new Intl.NumberFormat(locale).format(value);
    if (unit === "milliseconds") return t("milliseconds", { value: shown });
    return unit === "minutes" ? t("minutes", { value: shown }) : shown;
  };
}

/** Percent and dollars are typed with their decimals, and sent as whole hundredths. */
export const limitTyped = (unit: Unit, text: string) => (isHundredth(unit) ? centsTyped(text) : wholeNumber(text));
export const limitText = (unit: Unit, limit: number) => String(isHundredth(unit) ? limit / 100 : limit);
