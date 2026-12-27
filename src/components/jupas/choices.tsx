"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { comparisonSchema, maximumChoices, type Comparison, type JupasPlan } from "../../contracts/jupas";
import { linkedPagePath } from "../../contracts/routes";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Said, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { moved, OrderedList } from "../publishing/ordered-list";
import { ComparisonResult } from "./comparison";
import { DataNotice } from "./data-notice";
import type { JupasPlanWork } from "./use-plan";

/** Up to 20 programmes in the student's own order, and one set of grades against all of them. */
export function Choices({ work, plan }: { work: JupasPlanWork; plan: JupasPlan }) {
  const t = useTranslations("jupas");
  const locale = useLocale();
  const { choices, scenarios } = plan;
  const [chosen, setChosen] = useState<string | null>(null);
  const [result, setResult] = useState<{ of: string; comparison: Comparison } | null>(null);
  const [said, setSaid] = useState("");
  const request = useRequest();
  const scenario = scenarios.find(({ id }) => id === chosen) ?? scenarios[0];
  /** An answer belongs to exactly these grades and these programmes. */
  const asked = JSON.stringify([scenario?.grades, [...choices].sort()]);
  const comparison = result?.of === asked ? result.comparison : null;
  const compare = async () => {
    if (!scenario) return;
    const reply = await request.send({ method: "POST", path: withQuery("/jupas/comparisons", { locale }), body: { grades: scenario.grades, codes: choices }, reply: comparisonSchema, isKeyed: true });
    if (!reply?.ok) return;
    setResult({ of: asked, comparison: reply.data });
    setSaid(t("compared"));
  };
  if (choices.length === 0) return <p>{t("noChoices")}</p>;
  return (
    <div className={commerce.stack}>
      <p>{t("choicesIntro", { count: maximumChoices })}</p>
      <OrderedList
        label={t("choices")}
        items={choices.map((code) => ({
          key: code,
          name: code,
          content: <Link href={linkedPagePath(locale, "jupasProgramme", { programmeCode: code })}>{[code, comparison?.items.find((item) => item.code === code)?.title].filter(Boolean).join(" ")}</Link>,
        }))}
        onMove={(from, to) => void work.change((newest) => ({ choices: moved(newest.choices, from, to) }))}
        onRemove={(index) => void work.change((newest) => ({ choices: newest.choices.filter((code) => code !== choices[index]) }))}
      />
      <Section title={t("compare")}>
        <p>{t("compareIntro")}</p>
        {scenario ? (
          <>
            <div className={commerce.filters}>
              <Select label={t("whichGrades")} placeholder={t("whichGrades")} options={scenarios.map(({ id, name }) => ({ id, label: name }))} value={scenario.id} onChange={(id) => setChosen(String(id))} />
              <Button variant="primary" isBusy={request.isPending} isDisabled={request.waitSeconds > 0} onPress={() => void compare()}>
                {t("compareNow")}
              </Button>
            </div>
            <FormProblem failure={request.failure} waitSeconds={request.waitSeconds} />
          </>
        ) : (
          <p>{t("needsScenario")}</p>
        )}
        <Said>{comparison ? said : ""}</Said>
        {comparison && (
          <>
            <DataNotice data={comparison.data} />
            <p className={commerce.box}>{t("meaning")}</p>
            <ol aria-label={t("results")} className={commerce.list}>
              {choices.map((code) => {
                const item = comparison.items.find((one) => one.code === code);
                return (
                  <li key={code} className={commerce.item}>
                    {item ? (
                      <ComparisonResult item={item} grades={scenario?.grades ?? []} />
                    ) : (
                      <p>
                        <strong>{code}</strong> {t("leftData")}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </Section>
    </div>
  );
}
