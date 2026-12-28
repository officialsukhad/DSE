"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { addSettlementRequestSchema, settlementColumns, settlementSchema, settlementsResponseSchema } from "../../contracts/finance";
import type { FileRecord } from "../../contracts/materials";
import { linkedPagePath } from "../../contracts/routes";
import { SaveForm } from "../account/save-form";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { ListOfPages, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { useRequest } from "../identity/use-request";
import { FileUpload } from "../learning/file-upload";
import { momentOf } from "../learning/time";
import { cleanWords } from "../learning/words";
import { ActionFields } from "../operations/action";
import { centsTyped, errorsOfInput, errorsOfReply } from "../operations/errors";
import { ExportForm } from "../operations/export-form";
import { NeedsPermission } from "../publishing/staff-frame";

export const settlementLooks = { checking: "wait", matched: "good", differs: "wait", accepted: "good" } as const;

/** P26c. Statements of the payment company, set against our own records. */
export function SettlementsPage() {
  return (
    <NeedsPermission anyOf={["settlement.manage"]}>
      <Settlements />
    </NeedsPermission>
  );
}

function Settlements() {
  const t = useTranslations("settlements");
  const locale = useLocale();
  const pages = useOwnPages("/settlements", settlementsResponseSchema);
  const [said, setSaid] = useState("");
  return (
    <PageFrame title={t("title")} intro={t("intro")} isWide>
      <Said>{said}</Said>
      <Section title={t("add")}>
        <AddStatement
          onAdded={(reference) => {
            setSaid(t("added", { reference }));
            void pages.reload();
          }}
        />
      </Section>
      <Section title={t("all")}>
        <ListOfPages pages={pages} label={t("all")} empty={t("none")}>
          {({ id, reference, from, to, state, payoutCents, differenceCents }) => (
            <li key={id} className={commerce.item}>
              <div className={commerce.itemHead}>
                <Link href={linkedPagePath(locale, "settlementDetails", { settlementId: id })} className={commerce.name}>
                  {reference}
                </Link>
                <span className={commerce.amount}>{shownCents(locale, payoutCents)}</span>
              </div>
              <p className={commerce.row}>
                <StateBadge look={settlementLooks[state]}>{t(`states.${state}`)}</StateBadge>
                <span className={commerce.note}>
                  {t("days", { from: shownDay(locale, momentOf(from)), to: shownDay(locale, momentOf(to)) })}
                  {differenceCents !== 0 && ` · ${t("differenceOf", { amount: shownCents(locale, differenceCents) })}`}
                </span>
              </p>
            </li>
          )}
        </ListOfPages>
      </Section>
      <Section title={t("files")}>
        <ExportForm kinds={["settlements", "ledger"]} />
      </Section>
    </PageFrame>
  );
}

/** A payout is below zero when more was paid back than came in. */
const signedCents = (text: string) => {
  const [, minus, amount = ""] = /^\s*([-−]?)(.*)$/.exec(text) ?? [];
  const cents = centsTyped(amount);
  return cents !== null && minus && cents > 0 ? -cents : cents;
};
const nothing = { reference: "", payout: "", fileId: "", fileName: "" };

function AddStatement({ onAdded }: { onAdded: (reference: string) => void }) {
  const t = useTranslations("settlements");
  const all = useTranslations();
  const { values, change, reset } = useFormDraft<Record<string, string>>("settlement statement", nothing);
  const request = useRequest();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [take] = useState(() => (file: FileRecord) => change({ fileId: file.id, fileName: file.name }));
  if (!values.fileId) {
    return (
      <>
        <p>{t("addHelp")}</p>
        <p className={commerce.note}>
          {t("columns")} <code>{settlementColumns.join(",")}</code>
        </p>
        <FileUpload id="settlement statement" purpose="settlementStatement" label={t("choose")} onReady={take} />
      </>
    );
  }
  const save = async () => {
    const body = { fileId: values.fileId, reference: cleanWords(values.reference ?? ""), payoutCents: signedCents(values.payout ?? "") };
    const parsed = addSettlementRequestSchema.safeParse(body);
    const { payoutCents, ...wrong } = parsed.success ? {} : errorsOfInput(all, parsed.error, body);
    const found = { ...wrong, ...(payoutCents && { payout: values.payout ? t("amountWrong") : payoutCents }) };
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const result = await request.send({ method: "POST", path: "/settlements", body, reply: settlementSchema, isKeyed: true });
    if (result?.ok) {
      reset();
      onAdded(result.data.reference);
    } else if (result?.failure.code === "VALIDATION_FAILED") {
      const { payoutCents: payout, fileId, ...others } = errorsOfReply(all, result.failure.fields);
      setErrors({ ...others, ...(payout && { payout }), ...(fileId && { file: t("fileWrong") }) });
    }
  };
  return (
    <>
      <p>{t("ready", { name: values.fileName ?? "" })}</p>
      {errors.file && <p role="alert">{errors.file}</p>}
      <SaveForm request={request} errors={errors} onSave={() => void save()} saveLabel={t("compare")} after={<Button onPress={reset}>{t("other")}</Button>}>
        <ActionFields
          fields={[
            { name: "reference", label: t("reference"), help: t("referenceHelp"), max: 100 },
            { name: "payout", label: t("payoutTyped"), help: t("payoutHelp"), kind: "money" },
          ]}
          values={values}
          change={change}
        />
      </SaveForm>
    </>
  );
}
