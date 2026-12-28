"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { batchVersionRequestSchema, importBatchRequestSchema, migrationBatchSchema, migrationSchema, orderOutcomes, reversalSchema, reverseBatchRequestSchema, type MigrationBatch } from "../../contracts/migration";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { callApi } from "../identity/api-client";
import { saveText } from "../learning/csv";
import table from "../learning/table.module.css";
import { Action } from "../operations/action";
import { NeedsPermission } from "../publishing/staff-frame";
import { StillArriving } from "../states/in-order";
import { BatchComparison } from "./batch-comparison";
import { BatchOrders } from "./batch-orders";
import { BatchBadge, batchPath, Reading, Rehearsal, shownAmount } from "./parts";

/** One batch of old orders: what is in it, what to decide, importing, comparing, opening, and taking it back. */
export function MigrationBatchPage({ batchId }: { batchId: string }) {
  return (
    <NeedsPermission anyOf={["migration.run"]}>
      <Loader key={batchId} batchId={batchId} />
    </NeedsPermission>
  );
}

const lookAgainSeconds = 3;
const isWorking = (state: MigrationBatch["state"]) => state === "checking" || state === "importing" || state === "reversing";

function Loader({ batchId }: { batchId: string }) {
  const t = useTranslations("migration");
  const all = useTranslations();
  const locale = useLocale();
  const { data: batch, failure, reload, set } = useOwn(batchPath(batchId), migrationBatchSchema);
  const { data: migration, failure: migrationFailure } = useOwn("/migration", migrationSchema);
  const [said, setSaid] = useState("");
  /** Reads the orders again, after someone else changed one. */
  const [round, setRound] = useState(0);
  const mustLookAgain = batch !== null && isWorking(batch.state);
  useEffect(() => {
    if (!mustLookAgain) return;
    const again = setInterval(() => void reload(), lookAgainSeconds * 1000);
    return () => clearInterval(again);
  }, [mustLookAgain, reload]);
  const outdated = () => {
    setSaid(all("shared.changedElsewhere"));
    setRound((count) => count + 1);
    void reload();
  };
  const done = (next: MigrationBatch, words: string) => {
    set(next);
    setSaid(words);
  };
  return (
    <PageFrame
      title={batch?.reference ?? t("batches")}
      back={{ href: destinationPath(locale, "admin", "shopifyMigration"), label: t("title") }}
      intro={batch && <Origin batch={batch} />}
      isWide
      isLoading={!batch && !failure}
      failure={batch ? null : failure}
      onRetry={() => void reload()}
    >
      {batch && (
        <>
          {!migration && !migrationFailure && <StillArriving />}
          {migration?.isRehearsal && <Rehearsal />}
          <Said>{said}</Said>
          <Next batch={batch} onDone={done} onOutdated={outdated} />
          {batch.found.orders > 0 && <Found batch={batch} />}
          {(batch.state === "imported" || batch.state === "opened") && <BatchComparison key={batch.state} batch={batch} isRehearsal={migration?.isRehearsal ?? false} onOpened={(next) => done(next, t("done.open"))} onOutdated={outdated} />}
          {/* A decision makes a checked batch outdated. Its list stays where it is, so that nobody loses their place. */}
          {batch.found.orders > 0 && !isWorking(batch.state) && <BatchOrders key={`${batch.state === "outdated" ? "checked" : batch.state} ${round}`} batch={batch} onDecided={() => void reload()} onOutdated={outdated} />}
          {batch.actions.includes("reverse") && <TakeBack batch={batch} onDone={(next) => done(next, t("done.reverse"))} onOutdated={outdated} />}
          {batch.found.orders > 0 && <Report batch={batch} />}
        </>
      )}
    </PageFrame>
  );
}

function Origin({ batch: { state, source, fileName, createdAt, createdBy, importedAt, openedAt } }: { batch: MigrationBatch }) {
  const t = useTranslations("migration");
  const locale = useLocale();
  const time = shownMoment(locale, createdAt);
  return (
    <>
      <p className={commerce.row}>
        <BatchBadge state={state} />
        <span>{source === "file" ? fileName : t("fromShop")}</span>
      </p>
      <p className={commerce.note}>
        {[createdBy ? t("addedBy", { time, name: createdBy }) : t("added", { time }), importedAt && t("importedAt", { time: shownMoment(locale, importedAt) }), openedAt && t("openedAt", { time: shownMoment(locale, openedAt) })].filter(Boolean).join(" · ")}
      </p>
    </>
  );
}

type Done = (next: MigrationBatch, words: string) => void;

/** What the batch waits for, and the buttons for it. Opening stands with the comparison, and taking back at the end. */
function Next({ batch, onDone, onOutdated }: { batch: MigrationBatch; onDone: Done; onOutdated: () => void }) {
  const t = useTranslations("migration");
  const { id, version, hash, state, counts, progress, actions } = batch;
  const act = (action: "recheck" | "pause" | "resume", label: string) =>
    actions.includes(action) && (
      <Action
        key={action}
        id={`${action} ${id}`}
        label={label}
        schema={batchVersionRequestSchema}
        reply={migrationBatchSchema}
        call={() => ({ path: `${batchPath(id)}/${action}`, body: { version } })}
        onDone={(next) => onDone(next, t(`done.${action}`))}
        onOutdated={onOutdated}
      />
    );
  return (
    <Section title={t("next")}>
      <p role="status">{t(`stateHelp.${state}`)}</p>
      {(state === "importing" || state === "paused" || state === "reversing") && (
        <p className={commerce.row}>
          <progress max={Math.max(1, progress.total)} value={progress.done} aria-label={t("progress")} />
          <span>{t("progressOf", progress)}</span>
        </p>
      )}
      {counts.needsDecision > 0 && !isWorking(state) && <p className={`${commerce.box} ${commerce.warning}`}>{t("leftForLater", { count: counts.needsDecision })}</p>}
      <div className={commerce.row}>
        {act("recheck", t("recheck"))}
        {act("pause", t("pause"))}
        {act("resume", t(state === "imported" ? "retryFailed" : "resume"))}
      </div>
      {actions.includes("import") && hash && (
        <Action
          id={`import ${id}`}
          label={t("import", { count: counts.ready })}
          intro={t("importHelp")}
          isHeld
          variant="primary"
          schema={importBatchRequestSchema}
          reply={migrationBatchSchema}
          call={() => ({ path: `${batchPath(id)}/import`, body: { version, hash } })}
          onDone={(next) => onDone(next, t("done.import"))}
          onOutdated={onOutdated}
        />
      )}
    </Section>
  );
}

function Counts({ facts }: { facts: readonly (readonly [label: string, count: number])[] }) {
  return (
    <dl className={table.counts}>
      {facts.map(([label, count]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{count}</dd>
        </div>
      ))}
    </dl>
  );
}

const foundKeys = ["orders", "buyers", "products", "rows", "refunds", "withoutEmail", "withNote"] as const;

function Found({ batch: { found, counts, totals } }: { batch: MigrationBatch }) {
  const t = useTranslations("migration");
  const locale = useLocale();
  return (
    <>
      <Section title={t("found")}>
        <Counts facts={foundKeys.map((key) => [t(`foundCounts.${key}`), found[key]])} />
      </Section>
      <Section title={t("outcomes")}>
        <Counts facts={orderOutcomes.filter((key) => counts[key] > 0).map((key) => [t(`outcome.${key}`), counts[key]])} />
      </Section>
      {totals.length > 0 && (
        <Section title={t("money")}>
          <p className={commerce.note}>{t("moneyHelp")}</p>
          <div className={table.scroll} tabIndex={0} role="group" aria-label={t("money")}>
            <table className={`${table.table} ${table.numbers}`}>
              <thead>
                <tr>
                  <th scope="col">{t("currency")}</th>
                  <th scope="col">{t("foundCounts.orders")}</th>
                  <th scope="col">{t("paid")}</th>
                  <th scope="col">{t("refunded")}</th>
                </tr>
              </thead>
              <tbody>
                {totals.map(({ currency, orders, paidCents, refundedCents }) => (
                  <tr key={currency}>
                    <th scope="row">{currency}</th>
                    <td>{orders}</td>
                    <td>{shownAmount(locale, paidCents, currency)}</td>
                    <td>{shownAmount(locale, refundedCents, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
    </>
  );
}

type ChangeProps = { batch: MigrationBatch; onDone: (next: MigrationBatch) => void; onOutdated: () => void };

/** It is shown what would happen before anyone can hold the button down. */
function TakeBack(props: ChangeProps) {
  const t = useTranslations("migration");
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Section title={t("reverse")}>
      <p>{t("reverseHelp")}</p>
      <details className={commerce.fold} onToggle={({ currentTarget }) => setIsOpen(currentTarget.open)}>
        <summary>{t("seeReversal")}</summary>
        {isOpen && <Reversal key={props.batch.version} {...props} />}
      </details>
    </Section>
  );
}

function Reversal({ batch: { id, version }, onDone, onOutdated }: ChangeProps) {
  const t = useTranslations("migration");
  const { data, failure, reload } = useOwn(`${batchPath(id)}/reversal`, reversalSchema);
  if (!data) return <Reading failure={failure} reload={reload} />;
  return (
    <div className={commerce.stack}>
      <Counts
        facts={[
          [t("reversalOrders"), data.orders],
          [t("reversalAccess"), data.access],
          [t("reversalInvitations"), data.invitations],
        ]}
      />
      {data.kept.length > 0 && (
        <div>
          <p>{t("kept")}</p>
          <ul className={commerce.plain} aria-label={t("kept")}>
            {data.kept.map(({ sourceNumber, why }) => (
              <li key={`${sourceNumber} ${why}`}>{t("keptOne", { number: sourceNumber, why: t(`keptWhy.${why}`) })}</li>
            ))}
          </ul>
        </div>
      )}
      <Action
        id={`reverse ${id}`}
        label={t("reverse")}
        fields={[{ name: "reason", label: t("reason"), help: t("reasonHelp"), max: 500 }]}
        isHeld
        schema={reverseBatchRequestSchema}
        reply={migrationBatchSchema}
        call={({ reason }) => ({ path: `${batchPath(id)}/reverse`, body: { version, reason } })}
        onDone={onDone}
        onOutdated={onOutdated}
      />
    </div>
  );
}

function Report({ batch: { id, reference } }: { batch: MigrationBatch }) {
  const t = useTranslations("migration");
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const save = async () => {
    setIsBusy(true);
    setHasFailed(false);
    const result = await callApi<string>({ method: "GET", path: `${batchPath(id)}/report`, isText: true });
    setIsBusy(false);
    if (result.ok) saveText(`${reference}.csv`, result.data);
    else setHasFailed(true);
  };
  return (
    <div className={commerce.stack}>
      <p className={commerce.note}>{t("reportHelp")}</p>
      <div>
        <Button variant="outline" isBusy={isBusy} onPress={() => void save()}>
          {t("report")}
        </Button>
      </div>
      <div role="alert">{hasFailed && <p>{t("reportFailed")}</p>}</div>
    </div>
  );
}
