"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { comparisonProblemSchema, explainComparisonRequestSchema, migrationBatchSchema, migrationComparisonSchema, openBatchRequestSchema, type ComparisonProblem, type MigrationBatch, type MigrationComparison } from "../../contracts/migration";
import { useOwn } from "../account/use-own";
import commerce from "../commerce/commerce.module.css";
import { Said, Section, StateBadge } from "../commerce/parts";
import table from "../learning/table.module.css";
import { Action } from "../operations/action";
import { batchPath, Reading, shownAmount } from "./parts";

type BatchComparisonProps = { batch: MigrationBatch; isRehearsal: boolean; onOpened: (next: MigrationBatch) => void; onOutdated: () => void };

/** Both sides next to each other. Nothing opens before someone has explained every difference. */
export function BatchComparison({ batch, isRehearsal, onOpened, onOutdated }: BatchComparisonProps) {
  const t = useTranslations("migration");
  const { id, version, state, actions } = batch;
  const { data, failure, reload, set } = useOwn(`${batchPath(id)}/comparison`, migrationComparisonSchema);
  if (!data) {
    return (
      <Section title={t("comparison")}>
        <Reading failure={failure} reload={reload} />
      </Section>
    );
  }
  const { isBalanced, problems } = data;
  const explained = (next: ComparisonProblem) => set({ ...data, problems: problems.map((one) => (one.id === next.id ? next : one)) });
  return (
    <Section title={t("comparison")}>
      <p className={`${commerce.box} ${isBalanced ? commerce.good : commerce.warning}`}>{t(isBalanced ? "balanced" : "differs")}</p>
      <p className={commerce.note}>{t("comparisonHelp")}</p>
      <Sums comparison={data} />
      {problems.length > 0 && (
        <>
          <h3>{t("problems")}</h3>
          <ul aria-label={t("problems")} className={commerce.list}>
            {problems.map((problem) => (
              <Problem key={problem.id} batchId={id} problem={problem} canExplain={state === "imported"} onExplained={explained} onOutdated={() => void reload()} />
            ))}
          </ul>
        </>
      )}
      {actions.includes("open") &&
        (problems.some(({ explanation }) => explanation === null) ? (
          <p>{t("explainFirst")}</p>
        ) : (
          <Action
            id={`open ${id}`}
            label={t("open")}
            intro={t(isRehearsal ? "openRehearsal" : "openHelp")}
            fields={[{ name: "note", label: t(isBalanced ? "openNoteOptional" : "openNote"), kind: "long", isOptional: isBalanced, max: 1000 }]}
            isHeld
            variant="primary"
            schema={openBatchRequestSchema}
            reply={migrationBatchSchema}
            call={({ note }) => ({ path: `${batchPath(id)}/open`, body: { version, note: note || null } })}
            onDone={onOpened}
            onOutdated={() => {
              void reload();
              onOutdated();
            }}
          />
        ))}
    </Section>
  );
}

function Sums({ comparison: { sums } }: { comparison: MigrationComparison }) {
  const t = useTranslations("migration");
  const locale = useLocale();
  const shown = (what: MigrationComparison["sums"][number]["what"], currency: string | null, value: number) => (currency && (what === "paid" || what === "refunded") ? shownAmount(locale, value, currency) : new Intl.NumberFormat(locale).format(value));
  return (
    <div className={table.scroll} tabIndex={0} role="group" aria-label={t("comparison")}>
      <table className={`${table.table} ${table.numbers}`}>
        <thead>
          <tr>
            <th scope="col">{t("what")}</th>
            <th scope="col">{t("inShop")}</th>
            <th scope="col">{t("here")}</th>
            <th scope="col">{t("difference")}</th>
          </tr>
        </thead>
        <tbody>
          {sums.map(({ what, currency, source, here, difference }) => (
            <tr key={`${what} ${currency}`}>
              <th scope="row">{currency ? `${t(`compared.${what}`)} (${currency})` : t(`compared.${what}`)}</th>
              <td>{shown(what, currency, source)}</td>
              <td>{shown(what, currency, here)}</td>
              <td>{difference === 0 ? "0" : <strong>{shown(what, currency, difference)}</strong>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type ProblemProps = { batchId: string; problem: ComparisonProblem; canExplain: boolean; onExplained: (next: ComparisonProblem) => void; onOutdated: () => void };

function Problem({ batchId, problem: { id, why, sourceNumber, source, here, explanation }, canExplain, onExplained, onOutdated }: ProblemProps) {
  const t = useTranslations("migration");
  const [said, setSaid] = useState("");
  return (
    <li className={commerce.item}>
      <div className={commerce.itemHead}>
        <span className={commerce.name}>
          {sourceNumber}: {t(`why.${why}`)}
        </span>
        <StateBadge look={explanation === null ? "wait" : "good"}>{t(explanation === null ? "needsExplaining" : "isExplained")}</StateBadge>
      </div>
      <p>
        {t("inShop")}: {source ?? t("nothing")} · {t("here")}: {here ?? t("nothing")}
      </p>
      {explanation !== null && <p className={commerce.words}>{explanation}</p>}
      <Said>{said}</Said>
      {canExplain && (
        <Action
          id={`explain ${id}`}
          label={t(explanation === null ? "explain" : "changeExplanation")}
          named={sourceNumber}
          fields={[{ name: "explanation", label: t("explanation"), help: t("explanationHelp"), kind: "long", max: 1000 }]}
          start={{ explanation: explanation ?? "" }}
          schema={explainComparisonRequestSchema}
          reply={comparisonProblemSchema}
          call={({ explanation: typed }) => ({ method: "PUT", path: `${batchPath(batchId)}/comparison/problems/${encodeURIComponent(id)}`, body: { explanation: typed } })}
          onDone={(next) => {
            onExplained(next);
            setSaid(t("explained"));
          }}
          onOutdated={onOutdated}
        />
      )}
    </li>
  );
}
