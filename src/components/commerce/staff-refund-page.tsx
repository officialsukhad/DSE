"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import {
  managedRefundSchema,
  refundActionRequestSchema,
  type ManagedRefund,
  type RefundAction,
} from "../../contracts/commerce-staff";
import { ourFaultReasons } from "../../contracts/commerce";
import { destinationPath } from "../../contracts/routes";
import { SaveForm } from "../account/save-form";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import { mayHaveWorked, useRequest } from "../identity/use-request";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import styles from "./commerce.module.css";
import { refundStepLook, staffOrderPath, type MoneyWorkspace } from "./finance-lists";
import { dollarsOf, shownCents } from "./money";
import { PageFrame, Said, Section, StateBadge } from "./parts";
import { RefundAmounts, useRefundLines, type Amounts } from "./refund-amounts";
import { RefundUsage } from "./refund-usage";
import { useFormDraft } from "./use-form-draft";

type PageProps = { refundId: string; workspace: MoneyWorkspace };

export function StaffRefundPage(props: PageProps) {
  return (
    <NeedsPermission anyOf={["refund.approve"]}>
      <StaffRefund {...props} />
    </NeedsPermission>
  );
}

const isOpen = ({ state }: ManagedRefund) => state === "requested" || state === "awaitingSecond" || state === "failed";

function StaffRefund({ refundId, workspace }: PageProps) {
  const t = useTranslations("staffRefunds");
  const all = useTranslations();
  const locale = useLocale();
  const { data: refund, failure, reload, set } = useOwn(`/managed-refunds/${encodeURIComponent(refundId)}`, managedRefundSchema);
  const [said, setSaid] = useState("");
  return (
    <PageFrame
      title={refund ? t("title", { number: refund.order.number }) : all("staffOrders.refundsTitle")}
      back={{ href: destinationPath(locale, workspace, "refunds"), label: all("staffOrders.refundsTitle") }}
      isLoading={!refund && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {refund && (
        <>
          <p className={styles.row}>
            <StateBadge look={refundStepLook(refund.state)}>{t(`state.${refund.state}`)}</StateBadge>
            {refund.amountCents !== null && <span className={styles.amount}>{shownCents(locale, refund.amountCents)}</span>}
          </p>
          <p>
            {refund.studentName} · <Link href={staffOrderPath(locale, workspace, refund.order.id)}>{t("seeOrder")}</Link>
          </p>
          {refund.reason ? <p>{all(`refund.reasons.${refund.reason}`)}</p> : <p>{t("byStaff")}</p>}
          {refund.details && (
            <Section title={t("studentsWords")}>
              <p className={styles.words}>{refund.details}</p>
            </Section>
          )}
          <Said>{said}</Said>
          {refund.isDisputed && isOpen(refund) && <p className={`${styles.box} ${styles.warning}`}>{t("disputed")}</p>}
          <Section title={t("amounts")}>
            {refund.lines.length === 0 && <p>{t("wholePayment", { price: shownCents(locale, refund.payment.amountCents) })}</p>}
            <ul className={styles.plain}>
              {refund.lines.map((line) => (
                <li key={line.lineId}>
                  <span className={styles.name}>{shownIn(locale, line.title)}</span>
                  {line.amountCents !== null && `: ${shownCents(locale, line.amountCents)}`}
                  <br />
                  <span className={styles.note}>
                    {/* What is left does not count this refund, so it helps only while someone still decides. */}
                    {t(isOpen(refund) ? "paidLine" : "paidOnly", { paid: shownCents(locale, line.paidCents), left: shownCents(locale, line.leftCents) })}
                  </span>
                </li>
              ))}
            </ul>
            {refund.lines.length > 0 && <p className={styles.note}>{t("endsAccess")}</p>}
            <p>{t("paidAndAsked", { paid: shownMoment(locale, refund.payment.paidAt), asked: shownMoment(locale, refund.requestedAt) })}</p>
            {refund.reason && isOpen(refund) && <p className={styles.note}>{t(ourFaultReasons.includes(refund.reason) ? "ruleOurFault" : "rule")}</p>}
            {isOpen(refund) && (
              <p className={styles.note}>{t("secondNeeded", { price: shownCents(locale, refund.secondApprovalAboveCents) })}</p>
            )}
            {refund.message && (
              <p className={styles.words}>
                {t("message")}: {refund.message}
              </p>
            )}
          </Section>
          <RefundUsage refundId={refund.id} />
          <Decide
            refund={refund}
            reload={reload}
            onDone={(next, message) => {
              set(next);
              setSaid(message);
            }}
          />
          <Section title={t("history")}>
            <ol className={styles.list}>
              {refund.history.map(({ at, action, byName, note }, index) => (
                <li key={index} className={styles.message}>
                  <strong>{t(`event.${action}`)}</strong>
                  <span className={styles.note}>
                    {shownMoment(locale, at)}
                    {byName && ` · ${byName}`}
                  </span>
                  {note && <span className={styles.words}>{note}</span>}
                </li>
              ))}
            </ol>
          </Section>
        </>
      )}
    </PageFrame>
  );
}

type DecideProps = {
  refund: ManagedRefund;
  reload: () => Promise<void>;
  onDone: (refund: ManagedRefund, message: string) => void;
};

/** The student asked for whole courses, so the form starts with all that is left. */
function Decide({ refund, reload, onDone }: DecideProps) {
  const t = useTranslations();
  const request = useRequest();
  const refundLines = useRefundLines();
  const draft = useFormDraft(`decide/${refund.id}`, {
    action: null as RefundAction | null,
    amounts: Object.fromEntries(refund.lines.map(({ lineId, leftCents }) => [lineId, dollarsOf(leftCents)])) as Amounts,
    note: "",
    message: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { amounts, note, message } = draft.values;
  const action = refund.actions.find((offered) => offered === draft.values.action);

  const decide = async () => {
    const read = action === "approve" ? refundLines.read(refund.lines, amounts) : { lines: [], errors: {} };
    const parsed = refundActionRequestSchema.safeParse({
      action,
      version: refund.version,
      note,
      ...(action === "approve" && { lines: read.lines, message: message.trim() || null }),
      ...(action === "refuse" && { message }),
    });
    if (!parsed.success || Object.keys(read.errors).length > 0) {
      return setErrors({
        ...read.errors,
        ...(!note.trim() && { note: t("form.required") }),
        ...(action === "refuse" && !message.trim() && { message: t("form.required") }),
      });
    }
    setErrors({});
    const result = await request.send({
      method: "POST",
      path: `/managed-refunds/${encodeURIComponent(refund.id)}/actions`,
      body: parsed.data,
      reply: managedRefundSchema,
      isKeyed: true,
    });
    if (!result) return;
    if (result.ok) {
      draft.reset();
      return onDone(result.data, t(`staffRefunds.done.${parsed.data.action}`));
    }
    if (result.failure.code === "VALIDATION_FAILED") {
      setErrors(refundLines.refused(read.lines, refund.lines, result.failure.fields));
      void reload();
    } else if (["CONFLICT", "ACTION_FORBIDDEN"].includes(result.failure.code) || mayHaveWorked(result.failure)) void reload();
  };

  if (refund.actions.length === 0) return isOpen(refund) && !refund.isDisputed ? <p>{t("staffRefunds.noDecision")}</p> : null;
  if (!action) {
    return (
      <div className={styles.row}>
        {refund.actions.map((offered) => (
          <Button
            key={offered}
            variant="outline"
            onPress={() => {
              request.setFailure(null);
              setErrors({});
              draft.change({ action: offered });
            }}
          >
            {t(`staffRefunds.${offered}`)}
          </Button>
        ))}
      </div>
    );
  }
  return (
    <section aria-label={t(`staffRefunds.${action}`)} className={styles.box}>
      <SaveForm
        request={request}
        errors={errors}
        onSave={() => void decide()}
        saveLabel={t(`staffRefunds.${action}`)}
        after={
          <div>
            <Button onPress={() => draft.reset()}>{t("action.cancel")}</Button>
          </div>
        }
      >
        {action === "approve" && (
          <RefundAmounts lines={refund.lines} amounts={amounts} onChange={(amounts) => draft.change({ amounts })} />
        )}
        <TextField
          name="note"
          rows={3}
          maxLength={1000}
          autoFocus
          label={t("staffRefunds.note")}
          value={note}
          onChange={(note) => draft.change({ note })}
        />
        {(action === "approve" || action === "refuse") && (
          <TextField
            name="message"
            rows={3}
            maxLength={1000}
            label={t("staffRefunds.message")}
            {...(action === "approve" && { optional: t("form.optional") })}
            value={message}
            onChange={(message) => draft.change({ message })}
          />
        )}
      </SaveForm>
    </section>
  );
}
