"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { integrationSchema, integrationsResponseSchema, type Integration } from "../../contracts/operations";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, StateBadge } from "../commerce/parts";
import { Action } from "../operations/action";
import { NeedsPermission } from "../publishing/staff-frame";

/** What the site depends on, and whether it works. No key, address or message of a company is ever here. */
export function IntegrationsPage() {
  return (
    <NeedsPermission anyOf={["integration.manage"]}>
      <Integrations />
    </NeedsPermission>
  );
}

const looks = { working: "good", failing: "wait", simulated: undefined, notSet: undefined, unknown: undefined } as const;

function Integrations() {
  const t = useTranslations("integrations");
  const { data, failure, reload, set } = useOwn("/integrations", integrationsResponseSchema);
  const [said, setSaid] = useState("");
  const change = (changed: Integration) => {
    if (!data) return;
    set({ items: data.items.map((one) => (one.key === changed.key ? changed : one)) });
    setSaid(t("checked", { name: t(`keys.${changed.key}`), state: t(`states.${changed.state}`) }));
  };
  return (
    <PageFrame title={t("title")} intro={t("intro")} isWide isLoading={!data && !failure} failure={data ? null : failure} onRetry={() => void reload()}>
      <Said>{said}</Said>
      <ul aria-label={t("title")} className={commerce.list}>
        {data?.items.map((one) => <One key={one.key} integration={one} onChecked={change} />)}
      </ul>
    </PageFrame>
  );
}

function One({ integration: { key, state, checkedAt, lastWorkedAt, waiting, failed }, onChecked }: { integration: Integration; onChecked: (changed: Integration) => void }) {
  const t = useTranslations("integrations");
  const locale = useLocale();
  return (
    <li className={commerce.item}>
      <p className={commerce.row}>
        <strong>{t(`keys.${key}`)}</strong>
        <StateBadge look={looks[state]}>{t(`states.${state}`)}</StateBadge>
      </p>
      <p>{t(`help.${state}`)}</p>
      <p className={commerce.note}>
        {[checkedAt ? t("checkedAt", { time: shownMoment(locale, checkedAt) }) : t("neverChecked"), lastWorkedAt && t("workedAt", { time: shownMoment(locale, lastWorkedAt) }), t("waiting", { count: waiting }), t("failed", { count: failed })]
          .filter(Boolean)
          .join(" ")}
      </p>
      <Action id={`integration ${key}`} label={t("check")} named={t(`keys.${key}`)} call={() => ({ path: `/integrations/${key}/check` })} reply={integrationSchema} onDone={onChecked} />
    </li>
  );
}
