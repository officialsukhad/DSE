"use client";

import { useLocale, useTranslations } from "next-intl";
import type { FieldError } from "../../contracts/api";
import { TextField } from "../controls/text-field";
import type { Both } from "../publishing/form-values";
import { shownIn } from "../publishing/form-values";
import { centsOf, shownCents } from "./money";

/** A course of the order, and what can still be paid back for it. */
export type RefundLine = { lineId: string; title: Both; paidCents: number; leftCents: number };
export type Amounts = Readonly<Record<string, string>>;

const fieldOf = (lineId: string) => `amount-${lineId}`;

/** How much to pay back for each course. An empty field leaves the course out. */
export function RefundAmounts({ lines, amounts, onChange }: { lines: readonly RefundLine[]; amounts: Amounts; onChange: (amounts: Amounts) => void }) {
  const t = useTranslations("staffRefunds");
  const locale = useLocale();
  return lines
    .filter(({ leftCents }) => leftCents > 0)
    .map(({ lineId, title, leftCents }) => (
      <TextField
        key={lineId}
        name={fieldOf(lineId)}
        label={t("amountFor", { title: shownIn(locale, title) })}
        help={t("amountHelp", { price: shownCents(locale, leftCents) })}
        inputMode="decimal"
        autoComplete="off"
        value={amounts[lineId] ?? ""}
        onChange={(text) => onChange({ ...amounts, [lineId]: text })}
      />
    ));
}

/** Turns what was typed into the request, or into an error at each field. */
export function useRefundLines() {
  const t = useTranslations("staffRefunds");
  const locale = useLocale();
  const wrong = ({ leftCents }: RefundLine) => t("amountWrong", { price: shownCents(locale, leftCents) });
  return {
    read(lines: readonly RefundLine[], amounts: Amounts) {
      const errors: Record<string, string> = {};
      const open = lines.filter(({ leftCents }) => leftCents > 0);
      const typed = open.flatMap((line) => {
        const text = (amounts[line.lineId] ?? "").trim();
        if (text === "") return [];
        const amountCents = centsOf(text);
        if (amountCents === null || amountCents < 1 || amountCents > line.leftCents) {
          errors[fieldOf(line.lineId)] = wrong(line);
          return [];
        }
        return [{ lineId: line.lineId, amountCents }];
      });
      const first = open[0];
      if (typed.length === 0 && Object.keys(errors).length === 0 && first) errors[fieldOf(first.lineId)] = t("amountNeeded");
      return { lines: typed, errors };
    },
    /** The server knows best what is left, because another refund may have started meanwhile. */
    refused(sent: readonly { lineId: string }[], lines: readonly RefundLine[], fields: readonly FieldError[]) {
      const errors: Record<string, string> = {};
      for (const { path } of fields) {
        const index = /^lines\.(\d+)/.exec(path)?.[1];
        const line = lines.find(({ lineId }) => index !== undefined && lineId === sent[Number(index)]?.lineId);
        if (line) errors[fieldOf(line.lineId)] = wrong(line);
      }
      return errors;
    },
  };
}
