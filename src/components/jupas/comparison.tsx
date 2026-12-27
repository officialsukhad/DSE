"use client";

import { useLocale, useTranslations } from "next-intl";
import type { Comparison, JupasPlan, Programme } from "../../contracts/jupas";
import { shownList } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import table from "../learning/table.module.css";
import { OfficialSource } from "../planning/official-source";
import { named } from "./scenarios";
import { requirementWords, shownHundredths } from "./score";

type ComparisonResultProps = { item: Comparison["items"][number]; grades: JupasPlan["scenarios"][number]["grades"] };

/** What a rule gives for some grades. Facts about the rule, in words, with no colour and no forecast. */
export function ComparisonResult({ item: { code, title, institution, requirements, score, earlierScores, source }, grades }: ComparisonResultProps) {
  const t = useTranslations("jupas");
  const locale = useLocale();
  const listed = (names: string[]) => shownList(locale, names);
  const uncounted = grades.filter(({ subject }) => named.includes(subject));
  return (
    <>
      <h3>
        {code} {title}
      </h3>
      <p>{institution}</p>
      <h4>{t("requirements")}</h4>
      {requirements.length === 0 ? (
        <p>{t("noRequirements")}</p>
      ) : (
        <ul className={commerce.plain}>
          {requirements.map(({ requirement, isMet }, index) => (
            <li key={index}>
              {requirementWords(t, listed, requirement)}: <strong>{t(isMet ? "met" : "notMet")}</strong>
            </li>
          ))}
        </ul>
      )}
      <h4>{t("score")}</h4>
      {score ? (
        <>
          <p>
            <strong>{t("total", { total: shownHundredths(score.total), highest: shownHundredths(score.highest) })}</strong>
          </p>
          <details className={commerce.fold}>
            <summary>{t("howCounted")}</summary>
            <div className={table.scroll} tabIndex={0} role="group" aria-label={`${t("howCounted")}: ${code}`}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th scope="col">{t("subject")}</th>
                    <th scope="col">{t("points")}</th>
                    <th scope="col">{t("weight")}</th>
                  </tr>
                </thead>
                <tbody>
                  {score.counted.map(({ subject, points, weight }) => (
                    <tr key={subject}>
                      <th scope="row">{t(`subjects.${subject}`)}</th>
                      <td>{shownHundredths(points)}</td>
                      <td>× {shownHundredths(weight)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ) : (
        <p>{t("noScore")}</p>
      )}
      {uncounted.length > 0 && <p className={commerce.note}>{t("uncounted", { names: listed(uncounted.map(({ name }) => name ?? "")) })}</p>}
      <h4>{t("earlier")}</h4>
      <EarlierScores scores={earlierScores} code={code} />
      <OfficialSource source={source} />
    </>
  );
}

/** What the institution published about earlier years, in its own scale. */
export function EarlierScores({ scores, code }: { scores: Programme["earlierScores"]; code: string }) {
  const t = useTranslations("jupas");
  if (scores.length === 0) return <p>{t("noEarlier")}</p>;
  return (
    <>
      <ul aria-label={`${t("earlier")}: ${code}`} className={commerce.plain}>
        {scores.map(({ year, kind, score }) => (
          <li key={`${year} ${kind}`}>{t("earlierOne", { year: String(year), kind: t(`kinds.${kind}`), score: shownHundredths(score) })}</li>
        ))}
      </ul>
      <p className={commerce.note}>{t("earlierHelp")}</p>
    </>
  );
}
