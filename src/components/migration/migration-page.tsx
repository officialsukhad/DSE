"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  addBatchRequestSchema,
  cutoffRequestSchema,
  maximumMigrationOrders,
  migrationBatchesResponseSchema,
  migrationBatchSchema,
  migrationSchema,
  optionalShopifyColumns,
  shopifyOrderColumns,
  type Migration,
  type MigrationBatch,
} from "../../contracts/migration";
import { linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { FileUpload } from "../learning/file-upload";
import { Action } from "../operations/action";
import { momentOf, momentText } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { BatchBadge, Rehearsal } from "./parts";

/** P07a. The orders of the former shop, from the file or the connection to the students. Nothing is ever written to Shopify. */
export function MigrationPage() {
  return (
    <NeedsPermission anyOf={["migration.run"]}>
      <Overview />
    </NeedsPermission>
  );
}

function Overview() {
  const t = useTranslations("migration");
  const locale = useLocale();
  const { data, failure, reload, set } = useOwn("/migration", migrationSchema);
  const [said, setSaid] = useState("");
  return (
    <PageFrame title={t("title")} intro={t("intro")} isLoading={!data && !failure} failure={data ? null : failure} onRetry={() => void reload()}>
      {data && (
        <>
          {data.isRehearsal && <Rehearsal />}
          <Said>{said}</Said>
          <Shop
            migration={data}
            onChanged={(next) => {
              set(next);
              setSaid(t("cutoffSaved"));
            }}
            reload={() => void reload()}
          />
          <Section title={t("products")}>
            <p>{t("productsWaiting", { count: data.products.waiting })}</p>
            <p>
              <Link href={linkedPagePath(locale, "migrationProducts")}>{t("toProducts")}</Link>
            </p>
          </Section>
          <Section title={t("add")}>{data.store ? <AddOrders connection={data.connection} /> : <p>{t("noStore")}</p>}</Section>
          <Section title={t("batches")}>
            <OwnList path="/migration-batches" reply={migrationBatchesResponseSchema} label={t("batches")} empty={<p>{t("noBatches")}</p>}>
              {(batch) => <Batch key={batch.id} batch={batch} />}
            </OwnList>
          </Section>
        </>
      )}
    </PageFrame>
  );
}

const looks = { off: undefined, limited: "wait", ready: "good", failing: "wait" } as const satisfies Record<Migration["connection"], "good" | "wait" | undefined>;

function Shop({ migration: { version, store, connection, cutoffAt }, onChanged, reload }: { migration: Migration; onChanged: (next: Migration) => void; reload: () => void }) {
  const t = useTranslations("migration");
  const locale = useLocale();
  return (
    <Section title={t("shop")}>
      <p>{store ? t("address", { store }) : t("noAddress")}</p>
      <p className={commerce.row}>
        <span>{t("connection")}</span>
        <StateBadge look={looks[connection]}>{t(`connections.${connection}`)}</StateBadge>
      </p>
      <p className={commerce.note}>{t(`connectionHelp.${connection}`)}</p>
      <p>{cutoffAt ? t("cutoffNow", { time: shownMoment(locale, cutoffAt) }) : t("noCutoff")}</p>
      <Action
        id="migration cutoff"
        label={t(cutoffAt ? "changeCutoff" : "setCutoff")}
        intro={t("cutoffHelp")}
        fields={[
          { name: "cutoffAt", label: t("cutoffTyped"), help: t("hongKongTime"), kind: "moment" },
          { name: "reason", label: t("reason"), help: t("reasonHelp"), max: 500 },
        ]}
        start={{ cutoffAt: momentText(cutoffAt) }}
        schema={cutoffRequestSchema}
        reply={migrationSchema}
        call={(typed) => ({ method: "PUT", path: "/migration/cutoff", body: { version, cutoffAt: momentOf(typed.cutoffAt!), reason: typed.reason } })}
        onDone={onChanged}
        onOutdated={reload}
        explain={({ code }) => (code === "ACTION_FORBIDDEN" ? t("importRuns") : undefined)}
      />
    </Section>
  );
}

function AddOrders({ connection }: { connection: Migration["connection"] }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [fileId, setFileId] = useState<string | null>(null);
  const open = ({ id }: MigrationBatch) => router.push(linkedPagePath(locale, "migrationBatch", { batchId: id }));
  const add = async (id: string) => {
    setFileId(id);
    const result = await send({ method: "POST", path: "/migration-batches", body: { source: "file", fileId: id }, reply: migrationBatchSchema, isKeyed: true });
    if (result?.ok) open(result.data);
  };
  return (
    <>
      <p>{t("migration.fileHelp")}</p>
      <p className={commerce.note}>{t("migration.filePrivacy")}</p>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      {fileId && (isPending || failure) ? (
        <div>
          <Button variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void add(fileId)}>
            {t(isPending ? "migration.adding" : "action.tryAgain")}
          </Button>
        </div>
      ) : (
        <FileUpload id="former orders" purpose="shopifyOrders" label={t("migration.choose")} onReady={({ id }) => void add(id)} />
      )}
      <Columns />
      {(connection === "ready" || connection === "limited") && (
        <Action
          id="former orders by day"
          label={t("migration.addFromShop")}
          intro={t("migration.addFromShopHelp")}
          fields={[
            { name: "from", label: t("migration.firstDay"), kind: "date" },
            { name: "to", label: t("migration.lastDay"), kind: "date" },
          ]}
          schema={addBatchRequestSchema}
          reply={migrationBatchSchema}
          call={({ from, to }) => ({ path: "/migration-batches", body: { source: "connection", from, to } })}
          onDone={open}
          explain={({ code }) => (code === "ACTION_FORBIDDEN" ? t("migration.cannotAdd") : undefined)}
        />
      )}
    </>
  );
}

function Columns() {
  const t = useTranslations("migration");
  const names = (columns: readonly string[], label: string) => (
    <ul aria-label={label} className={commerce.plain}>
      {columns.map((column) => (
        <li key={column}>
          <code>{column}</code>
        </li>
      ))}
    </ul>
  );
  return (
    <details className={commerce.fold}>
      <summary>{t("columns")}</summary>
      <div className={commerce.stack}>
        <p>{t("columnsNeeded")}</p>
        {names(shopifyOrderColumns, t("columnsNeeded"))}
        <p>{t("columnsOptional")}</p>
        {names(optionalShopifyColumns, t("columnsOptional"))}
        <p>{t("columnsOther", { count: maximumMigrationOrders })}</p>
      </div>
    </details>
  );
}

function Batch({ batch: { id, reference, state, source, fileName, found, createdAt, createdBy } }: { batch: MigrationBatch }) {
  const t = useTranslations("migration");
  const locale = useLocale();
  const time = shownMoment(locale, createdAt);
  return (
    <li className={commerce.item}>
      <div className={commerce.itemHead}>
        <Link href={linkedPagePath(locale, "migrationBatch", { batchId: id })}>{reference}</Link>
        <BatchBadge state={state} />
      </div>
      <p>{source === "file" ? fileName : t("fromShop")}</p>
      <p className={commerce.note}>
        {createdBy ? t("addedBy", { time, name: createdBy }) : t("added", { time })}
        {found.orders > 0 && ` · ${t("foundOrders", { count: found.orders })}`}
      </p>
    </li>
  );
}
