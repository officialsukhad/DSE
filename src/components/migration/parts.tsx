"use client";

import { useTranslations } from "next-intl";
import type { BatchState } from "../../contracts/migration";
import type { Locale } from "../../i18n/locales";
import type { useOwn } from "../account/use-own";
import commerce from "../commerce/commerce.module.css";
import { StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";

/** `good` is done, and `wait` is for a person to go on with. */
const looks = {
  checking: undefined,
  checked: "wait",
  outdated: "wait",
  unreadable: "wait",
  importing: undefined,
  paused: "wait",
  imported: "wait",
  opened: "good",
  reversing: undefined,
  reversed: undefined,
} as const satisfies Record<BatchState, "good" | "wait" | undefined>;

export function BatchBadge({ state }: { state: BatchState }) {
  const t = useTranslations("migration");
  return <StateBadge look={looks[state]}>{t(`states.${state}`)}</StateBadge>;
}

export function Rehearsal() {
  const t = useTranslations("migration");
  return <p className={`${commerce.box} ${commerce.warning}`}>{t("rehearsal")}</p>;
}

/** An amount of the former shop in its own currency. Dollars of other places look the same, so the code is always there. */
export const shownAmount = (locale: Locale, cents: number, currency: string) => new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "code" }).format(cents / 100);

export const batchPath = (id: string): `/${string}` => `/migration-batches/${encodeURIComponent(id)}`;

/** Waiting, or a problem with its button, in the place of something that is read by itself. */
export function Reading({ failure, reload }: Pick<ReturnType<typeof useOwn>, "failure" | "reload">) {
  const t = useTranslations();
  if (!failure) return <p role="status" data-loading="">{t("a11y.loadingContent")}</p>;
  return (
    <FormProblem
      failure={failure}
      waitSeconds={0}
      action={
        <Button variant="outline" onPress={() => void reload()}>
          {t("action.tryAgain")}
        </Button>
      }
    />
  );
}
