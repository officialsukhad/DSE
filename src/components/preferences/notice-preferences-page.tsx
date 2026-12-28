"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { noticeGroups, notificationPreferencesSchema, saveNotificationPreferencesRequestSchema, type NotificationPreferences } from "../../contracts/requests";
import { linkedPagePath } from "../../contracts/routes";
import { OwnPage } from "../account/own-page";
import { SaveForm } from "../account/save-form";
import { useOwn } from "../account/use-own";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Checkbox } from "../controls/checkbox";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { errorsOfReply } from "../operations/errors";

/** What comes to this person, where, and when no email is sent. */
export function NoticePreferencesPage() {
  const t = useTranslations("noticePreferences");
  return <OwnPage title={t("title")}>{() => <Notices />}</OwnPage>;
}

function Notices() {
  const t = useTranslations("noticePreferences");
  const all = useTranslations();
  const locale = useLocale();
  const { data, failure, reload, set } = useOwn("/account/notification-preferences", notificationPreferencesSchema);
  const [said, setSaid] = useState("");
  return (
    <PageFrame title={t("title")} intro={t("intro")} back={{ href: linkedPagePath(locale, "account"), label: all("account.title") }} isLoading={!data && !failure} failure={data ? null : failure} onRetry={() => void reload()}>
      <Said>{said}</Said>
      {data && (
        <NoticeForm
          saved={data}
          onSaved={(next) => {
            set(next);
            setSaid(t("saved"));
          }}
          onOutdated={() => {
            setSaid(t("changedElsewhere"));
            void reload();
          }}
        />
      )}
    </PageFrame>
  );
}

type NoticeFormProps = { saved: NotificationPreferences; onSaved: (saved: NotificationPreferences) => void; onOutdated: () => void };

function NoticeForm({ saved, onSaved, onOutdated }: NoticeFormProps) {
  const t = useTranslations("noticePreferences");
  const all = useTranslations();
  const locale = useLocale();
  const request = useRequest();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { values, change, reset } = useFormDraft("notice preferences", {
    groups: saved.groups,
    isQuiet: saved.quiet !== null,
    from: saved.quiet?.from ?? "22:00",
    to: saved.quiet?.to ?? "08:00",
  });
  const { groups, isQuiet, from, to } = values;
  const edit = (group: string, part: { onSite?: boolean; byEmail?: boolean }) => change({ groups: groups.map((one) => (one.group === group ? { ...one, ...part } : one)) });
  const save = async () => {
    const wrong: Record<string, string> = {};
    if (isQuiet && !from) wrong["quiet.from"] = all("form.required");
    if (isQuiet && !to) wrong["quiet.to"] = all("form.required");
    if (isQuiet && from && from === to) wrong["quiet.to"] = t("sameTime");
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    const body = saveNotificationPreferencesRequestSchema.parse({
      version: saved.version,
      groups: groups.flatMap(({ group, onSite, byEmail }) => (group === "marketing" ? [] : [{ group, onSite, byEmail }])),
      quiet: isQuiet ? { from, to } : null,
    });
    const result = await request.send({ method: "PUT", path: "/account/notification-preferences", body, reply: notificationPreferencesSchema });
    if (!result) return;
    if (result.ok) {
      reset();
      onSaved(result.data);
    } else if (result.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields));
    else if (result.failure.code === "CONFLICT") {
      request.setFailure(null);
      onOutdated();
    }
  };
  return (
    <SaveForm request={request} errors={errors} onSave={() => void save()}>
      <p>{t("always")}</p>
      {noticeGroups.map((group) => {
        const one = groups.find((other) => other.group === group);
        if (!one) return null;
        return (
          <fieldset key={group} className={commerce.box}>
            <legend>
              <strong>{t(`groups.${group}`)}</strong>
            </legend>
            <p className={commerce.note}>{t(`help.${group}`)}</p>
            {group === "marketing" ? (
              <p>
                {t(one.byEmail || one.onSite ? "marketingOn" : "marketingOff")} <Link href={linkedPagePath(locale, "account")}>{t("changeMarketing")}</Link>
              </p>
            ) : (
              <>
                <Checkbox label={t("onSite")} aria-label={`${t("onSite")}: ${t(`groups.${group}`)}`} isSelected={one.onSite} onChange={(onSite) => edit(group, { onSite })} />
                {one.canEmail ? (
                  <Checkbox label={t("byEmail")} aria-label={`${t("byEmail")}: ${t(`groups.${group}`)}`} isSelected={one.byEmail} onChange={(byEmail) => edit(group, { byEmail })} />
                ) : (
                  <p className={commerce.note}>{t("noEmail")}</p>
                )}
              </>
            )}
          </fieldset>
        );
      })}
      <fieldset className={commerce.box}>
        <legend>
          <strong>{t("quiet")}</strong>
        </legend>
        <Checkbox label={t("quietOn")} help={t("quietHelp")} isSelected={isQuiet} onChange={(next) => change({ isQuiet: next })} />
        {isQuiet && (
          <div className={commerce.fields}>
            <TextField name="quiet.from" type="time" label={t("from")} value={from} onChange={(next) => change({ from: next })} />
            <TextField name="quiet.to" type="time" label={t("to")} value={to} onChange={(next) => change({ to: next })} />
          </div>
        )}
      </fieldset>
    </SaveForm>
  );
}
