"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { siteSettingsSchema, type SiteSettings } from "../../contracts/operations";
import { useOwn } from "../account/use-own";
import { shownDay } from "../catalogue/format";
import { AiSettings } from "../assistant/ai-settings";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Form } from "../controls/form";
import { HoldButton } from "../controls/hold-button";
import { Select } from "../controls/select";
import { Tabs } from "../controls/tabs";
import { TextField } from "../controls/text-field";
import { ConfirmIdentity, needsConfirming } from "../identity/confirm-identity";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { momentOf } from "../learning/time";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { momentOf as momentIn, momentText } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { useDraft } from "../publishing/use-draft";
import { MaintenanceWords } from "./maintenance-notice";

/** P30c. Hours, holidays, and what is open. */
export function SystemSettingsPage() {
  return (
    <NeedsPermission anyOf={["setting.edit"]}>
      <Settings />
    </NeedsPermission>
  );
}

function Settings() {
  const t = useTranslations("siteSettings");
  const ai = useTranslations("aiSettings");
  const { data, failure, reload, set } = useOwn("/site-settings", siteSettingsSchema);
  const [said, setSaid] = useState("");
  return (
    <PageFrame title={t("title")} intro={t("intro")} isLoading={!data && !failure} failure={data ? null : failure} onRetry={() => void reload()}>
      <Said>{said}</Said>
      {data && (
        <Tabs
          label={t("title")}
          items={[
            {
              id: "general",
              label: ai("tabGeneral"),
              content: (
                <SettingsForm
                  settings={data}
                  reload={() => void reload()}
                  onSaved={(saved) => {
                    set(saved);
                    setSaid(t("saved"));
                  }}
                />
              ),
            },
            { id: "ai", label: ai("tab"), content: <AiSettings /> },
          ]}
        />
      )}
    </PageFrame>
  );
}

const states = ["off", "announced", "readOnly"] as const;
const formOf = ({ supportFrom, supportTo, holidays, communityOpen, gameOpen, maintenance: { state, startsAt, endsAt, message } }: SiteSettings) => ({
  ...{ supportFrom, supportTo, holidays, communityOpen, gameOpen },
  state,
  startsAt: momentText(startsAt),
  endsAt: momentText(endsAt),
  en: message.en,
  zh: message["zh-HK"],
  newDay: "",
});
type FormValues = ReturnType<typeof formOf>;
const settingsOf = (version: number, { supportFrom, supportTo, holidays, communityOpen, gameOpen, state, startsAt, endsAt, en, zh }: FormValues) => ({
  ...{ version, supportFrom, supportTo, holidays, communityOpen, gameOpen },
  maintenance: { state, startsAt: momentIn(startsAt), endsAt: momentIn(endsAt), message: { en: en.trim(), "zh-HK": zh.trim() } },
});

type SettingsFormProps = { settings: SiteSettings; reload: () => void; onSaved: (settings: SiteSettings) => void };

function SettingsForm({ settings, reload, onSaved }: SettingsFormProps) {
  const t = useTranslations("siteSettings");
  const all = useTranslations();
  const locale = useLocale();
  const saved = formOf(settings);
  const work = useDraft("site settings", settings.version, saved);
  const { form, change } = work;
  const request = useRequest();
  const { failure, isPending, waitSeconds, setFailure } = request;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const next = settingsOf(settings.version, form);
  /** What everyone on the site notices. It is held down to confirm. */
  const effects = [
    form.communityOpen !== saved.communityOpen && t(form.communityOpen ? "communityOpens" : "communityCloses"),
    form.gameOpen !== saved.gameOpen && t(form.gameOpen ? "gameOpens" : "gameCloses"),
    form.state !== saved.state && t(`becomes.${form.state}`),
  ].filter((one) => one !== false);

  const save = async () => {
    const found: Record<string, string> = {};
    if (form.state === "announced" && !form.startsAt) found["maintenance.startsAt"] = all("form.required");
    if (form.startsAt && form.endsAt && form.endsAt <= form.startsAt) found["maintenance.endsAt"] = t("endsBeforeStart");
    if ((form.en.trim() === "") !== (form.zh.trim() === "")) found[form.en.trim() ? "maintenance.message.zh-HK" : "maintenance.message.en"] = t("bothLanguages");
    if (form.supportFrom >= form.supportTo) found.supportTo = t("closesBeforeOpens");
    const parsed = siteSettingsSchema.safeParse(next);
    const wrong = { ...(!parsed.success && errorsOfInput(all, parsed.error, next)), ...found };
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    const result = await request.send({ method: "PUT", path: "/site-settings", body: next, reply: siteSettingsSchema });
    if (!result) return;
    if (result.ok) {
      work.drop();
      return onSaved(result.data);
    }
    if (result.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields));
    if (result.failure.code === "CONFLICT") reload();
  };
  if (needsConfirming(failure)) return <ConfirmIdentity request={request} onConfirmed={() => void save()} />;
  const choose = (choice: () => void) => () => {
    setFailure(null);
    choice();
  };
  return (
    <>
      {work.isOutdated && (
        <div role="alert" className={`${commerce.box} ${commerce.warning}`}>
          <strong>{t("changedElsewhere")}</strong>
          <p>
            {t("nowSaved", {
              from: settings.supportFrom,
              to: settings.supportTo,
              days: settings.holidays.length,
              community: t(settings.communityOpen ? "open" : "closed"),
              game: t(settings.gameOpen ? "open" : "closed"),
              notice: t(`states.${settings.maintenance.state}`),
            })}
          </p>
          <div className={commerce.row}>
            <Button variant="outline" onPress={choose(work.keepMine)}>
              {all("kept.keepMine")}
            </Button>
            <Button variant="outline" onPress={choose(work.drop)}>
              {all("kept.takeOther")}
            </Button>
          </div>
        </div>
      )}
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          if (effects.length === 0 && !work.isOutdated) void save();
        }}
      >
        <Section title={t("hours")}>
          <p className={commerce.note}>{t("hoursHelp")}</p>
          <div className={commerce.fields}>
            <TextField name="supportFrom" type="time" label={t("from")} value={form.supportFrom} onChange={(supportFrom) => change({ supportFrom })} />
            <TextField name="supportTo" type="time" label={t("to")} value={form.supportTo} onChange={(supportTo) => change({ supportTo })} />
          </div>
        </Section>
        <Section title={t("holidays")}>
          <p className={commerce.note}>{t("holidaysHelp")}</p>
          {form.holidays.length === 0 ? (
            <p>{t("noHolidays")}</p>
          ) : (
            <ul aria-label={t("holidays")} className={commerce.plain}>
              {form.holidays.map((day) => (
                <li key={day} className={commerce.row}>
                  <span>{shownDay(locale, momentOf(day))}</span>
                  <Button aria-label={`${t("removeDay")}: ${shownDay(locale, momentOf(day))}`} onPress={() => change({ holidays: form.holidays.filter((other) => other !== day) })}>
                    {t("removeDay")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className={commerce.filters}>
            <TextField name="holidays" type="date" label={t("newDay")} value={form.newDay} onChange={(newDay) => change({ newDay })} />
            <Button variant="outline" isDisabled={!form.newDay || form.holidays.includes(form.newDay) || form.holidays.length >= 60} onPress={() => change({ holidays: [...form.holidays, form.newDay].sort(), newDay: "" })}>
              {t("addDay")}
            </Button>
          </div>
        </Section>
        <Section title={t("switches")}>
          <p className={commerce.note}>{t("switchesHelp")}</p>
          <Checkbox name="communityOpen" label={t("community")} help={t("communityHelp")} isSelected={form.communityOpen} onChange={(communityOpen) => change({ communityOpen })} />
          <Checkbox name="gameOpen" label={t("game")} help={t("gameHelp")} isSelected={form.gameOpen} onChange={(gameOpen) => change({ gameOpen })} />
        </Section>
        <Section title={t("maintenance")}>
          <Select name="maintenance.state" label={t("state")} placeholder={t("state")} options={states.map((id) => ({ id, label: t(`states.${id}`) }))} value={form.state} onChange={(id) => change({ state: id as FormValues["state"] })} />
          <p className={commerce.note}>{t(`stateHelp.${form.state}`)}</p>
          {form.state !== "off" && (
            <>
              <div className={commerce.fields}>
                <TextField name="maintenance.startsAt" type="datetime-local" label={t("startsAt")} help={t("hongKong")} value={form.startsAt} onChange={(startsAt) => change({ startsAt })} />
                <TextField name="maintenance.endsAt" type="datetime-local" label={t("endsAt")} help={t("hongKong")} optional={all("form.optional")} value={form.endsAt} onChange={(endsAt) => change({ endsAt })} />
              </div>
              <TextField name="maintenance.message.en" label={t("messageEn")} help={t("messageHelp")} optional={all("form.optional")} maxLength={300} value={form.en} onChange={(en) => change({ en })} />
              <TextField name="maintenance.message.zh-HK" label={t("messageZh")} optional={all("form.optional")} maxLength={300} value={form.zh} onChange={(zh) => change({ zh })} />
              <div className={commerce.box}>
                <strong>{t("preview")}</strong>
                <MaintenanceWords maintenance={next.maintenance} />
              </div>
            </>
          )}
        </Section>
        {effects.length > 0 && (
          <div className={commerce.box}>
            <strong>{t("effects")}</strong>
            <ul className={commerce.plain}>
              {effects.map((one) => (
                <li key={one}>{one}</li>
              ))}
            </ul>
          </div>
        )}
        <FormProblem failure={work.isOutdated ? null : failure} waitSeconds={waitSeconds} />
        <div>
          {effects.length > 0 ? (
            <HoldButton label={all("shared.hold", { action: t("save") })} question={effects.join(" ")} yes={t("save")} no={all("action.cancel")} isBusy={isPending} isDisabled={waitSeconds > 0 || work.isOutdated} onConfirm={() => void save()} />
          ) : (
            <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0 || work.isOutdated || !work.isChanged}>
              {t("save")}
            </Button>
          )}
        </div>
      </Form>
    </>
  );
}
