"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { failedEmailsResponseSchema, retryEmailRequestSchema, type FailedEmail } from "../../contracts/commerce-staff";
import { SaveForm } from "../account/save-form";
import { useOwnPages } from "../account/use-own-pages";
import { shownMoment } from "../catalogue/format";
import styles from "../commerce/commerce.module.css";
import { staffOrderPath } from "../commerce/finance-lists";
import { ListOfPages, PageFrame, Said } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Tabs } from "../controls/tabs";
import { TextField } from "../controls/text-field";
import { fieldErrorsOf, fieldErrorWording } from "../identity/failure-wording";
import { useRequest } from "../identity/use-request";
import { NeedsPermission } from "../publishing/staff-frame";
import { EmailDeliveries } from "../system/email-deliveries";

/** The Super admin's part of P30b. */
export function FailedEmailsPage() {
  return (
    <NeedsPermission anyOf={["integration.manage"]}>
      <Emails />
    </NeedsPermission>
  );
}

function Emails() {
  const t = useTranslations();
  return (
    <PageFrame title={t("failedEmails.title")} intro={t("failedEmails.intro")} isWide>
      <Tabs
        label={t("failedEmails.title")}
        items={[
          { id: "failed", label: t("emailDeliveries.tabFailed"), content: <FailedEmails /> },
          { id: "all", label: t("emailDeliveries.tabAll"), content: <EmailDeliveries /> },
        ]}
      />
    </PageFrame>
  );
}

function FailedEmails() {
  const t = useTranslations("failedEmails");
  const locale = useLocale();
  const pages = useOwnPages("/failed-emails", failedEmailsResponseSchema);
  const [said, setSaid] = useState("");
  return (
    <>
      <Said>{said}</Said>
      <ListOfPages pages={pages} label={t("list")} empty={t("none")}>
        {(email) => (
          <li key={email.id} className={styles.item}>
            <strong>{t(`kinds.${email.kind}`)}</strong>
            <p>{t(`problems.${email.problem}`)}</p>
            <p className={styles.note}>
              {t("times", { attempts: email.attempts, created: shownMoment(locale, email.createdAt), failed: shownMoment(locale, email.failedAt) })}
            </p>
            {email.order && (
              <p>
                <Link href={staffOrderPath(locale, "admin", email.order.id)}>{t("order", { number: email.order.number })}</Link>
              </p>
            )}
            <Retry
              email={email}
              onRetried={() => {
                setSaid(t("retried"));
                void pages.reload();
              }}
            />
          </li>
        )}
      </ListOfPages>
    </>
  );
}

const nothingTyped = { isOpen: false, note: "" };

function Retry({ email, onRetried }: { email: FailedEmail; onRetried: () => void }) {
  const t = useTranslations();
  const { values, change, reset } = useFormDraft(`failedEmail ${email.id}`, nothingTyped);
  const request = useRequest();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const name = t(`failedEmails.kinds.${email.kind}`);
  if (!values.isOpen) {
    return (
      <div>
        <Button variant="outline" aria-label={t("failedEmails.retryNamed", { name })} onPress={() => change({ isOpen: true })}>
          {t("failedEmails.retry")}
        </Button>
      </div>
    );
  }
  const retry = async () => {
    const input = { note: values.note };
    const parsed = retryEmailRequestSchema.safeParse(input);
    if (!parsed.success) return setErrors(fieldErrorWording(t, fieldErrorsOf(parsed.error, input)));
    setErrors({});
    const result = await request.send({ method: "POST", path: `/failed-emails/${encodeURIComponent(email.id)}/retry`, body: parsed.data, isKeyed: true });
    if (!result?.ok) return;
    reset();
    onRetried();
  };
  return (
    <div role="group" aria-label={t("failedEmails.retryNamed", { name })} className={styles.box}>
      <SaveForm
        request={request}
        errors={errors}
        onSave={() => void retry()}
        saveLabel={t("failedEmails.retry")}
        after={
          <div>
            <Button onPress={reset}>{t("action.cancel")}</Button>
          </div>
        }
      >
        <TextField
          autoFocus
          name="note"
          label={t("failedEmails.note")}
          help={t("failedEmails.noteHelp")}
          rows={2}
          maxLength={1000}
          value={values.note}
          onChange={(note) => change({ note })}
        />
      </SaveForm>
    </div>
  );
}
