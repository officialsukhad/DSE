"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { forms } from "../../contracts/catalogue";
import { avatars, preferencesSchema, type Preferences } from "../../contracts/requests";
import { SaveForm } from "../account/save-form";
import { Section } from "../account/section";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { CheckboxGroup } from "../controls/checkbox-group";
import { Select } from "../controls/select";
import { useResource } from "../identity/resource";
import { useRequest } from "../identity/use-request";
import { hongKongToday } from "../learning/time";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { useSubjects } from "../planning/use-subjects";
import { Avatar } from "./avatar";
import styles from "./preferences.module.css";
import { preferencesResource } from "./preferences";

const none = "-";

/** The picture, the studies and the display of the signed-in person. */
export function PreferencesForm({ isStudent }: { isStudent: boolean }) {
  const t = useTranslations("preferences");
  const { data, failure } = useResource(preferencesResource);
  return (
    <Section title={t("title")}>
      {data ? (
        <Fields saved={data} isStudent={isStudent} />
      ) : failure ? (
        <>
          <p role="alert">{t("notLoaded")}</p>
          <div>
            <Button variant="outline" onPress={() => void preferencesResource.load()}>
              {t("again")}
            </Button>
          </div>
        </>
      ) : (
        <p role="status" data-loading="">{t("loading")}</p>
      )}
    </Section>
  );
}

function Fields({ saved, isStudent }: { saved: Preferences; isStudent: boolean }) {
  const t = useTranslations("preferences");
  const all = useTranslations();
  const { version, ...rest } = saved;
  const { values, change, reset } = useFormDraft("preferences", rest);
  const { avatar, academic, display } = values;
  const subjects = useSubjects();
  const choices = {
    motion: (["system", "reduced"] as const).map((id) => ({ id, label: t(`display.motionChoices.${id}`) })),
    text: (["normal", "large"] as const).map((id) => ({ id, label: t(`display.textChoices.${id}`) })),
    contrast: (["system", "more"] as const).map((id) => ({ id, label: t(`display.contrastChoices.${id}`) })),
  };
  const request = useRequest();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [said, setSaid] = useState("");
  const thisYear = Number(hongKongToday().slice(0, 4));
  const years = [...new Set([...(academic.examYear ? [academic.examYear] : []), ...Array.from({ length: 5 }, (_, index) => Math.max(thisYear, 2027) + index)])].sort((a, b) => a - b);

  const save = async () => {
    setSaid("");
    const body = { version, ...values };
    const parsed = preferencesSchema.safeParse(body);
    setErrors(parsed.success ? {} : errorsOfInput(all, parsed.error, body));
    if (!parsed.success) return;
    const result = await request.send({ method: "PUT", path: "/account/preferences", body, reply: preferencesSchema });
    if (!result) return;
    if (result.ok) {
      preferencesResource.set(result.data);
      reset();
      setSaid(t("saved"));
    } else if (result.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields));
    else if (result.failure.code === "CONFLICT") {
      // What was chosen here stays, and the next press saves it over the newer version.
      request.setFailure(null);
      setSaid(t("changedElsewhere"));
      await preferencesResource.load();
    }
  };
  return (
    <>
      <p role="status">{said}</p>
      <SaveForm request={request} errors={errors} saveLabel={t("save")} onSave={() => void save()}>
        <div className={styles.chosen}>
          <Avatar avatar={avatar} />
          <Select name="avatar" label={t("avatar")} help={t("avatarHelp")} placeholder={t("avatar")} options={avatars.map((id) => ({ id, label: t(`avatars.${id}`) }))} value={avatar} onChange={(id) => change({ avatar: id as Preferences["avatar"] })} />
        </div>
        {isStudent && (
          <>
            <Select
              name="academic.examYear"
              label={t("examYear")}
              help={t("examYearHelp")}
              placeholder={t("examYear")}
              options={[{ id: none, label: t("notSaid") }, ...years.map((year) => ({ id: String(year), label: String(year) }))]}
              value={academic.examYear ? String(academic.examYear) : none}
              onChange={(id) => change({ academic: { ...academic, examYear: id === none ? null : Number(id) } })}
            />
            <Select
              name="academic.form"
              label={t("form")}
              placeholder={t("form")}
              options={[{ id: none, label: t("notSaid") }, ...forms.map((id) => ({ id, label: t(`forms.${id}`) }))]}
              value={academic.form ?? none}
              onChange={(id) => change({ academic: { ...academic, form: id === none ? null : (id as Preferences["academic"]["form"]) } })}
            />
            <CheckboxGroup
              name="academic.subjects"
              label={t("subjects")}
              help={subjects.hasFailed ? t("subjectsFailed") : t("subjectsHelp")}
              options={subjects.with(academic.subjects)}
              value={academic.subjects}
              onChange={(next) => change({ academic: { ...academic, subjects: next } })}
              isInvalid={academic.subjects.length > 8}
            />
          </>
        )}
        {(["motion", "text", "contrast"] as const).map((key) => (
          <Select
            key={key}
            name={`display.${key}`}
            label={t(`display.${key}`)}
            placeholder={t(`display.${key}`)}
            options={choices[key]}
            value={display[key]}
            onChange={(id) => change({ display: { ...display, [key]: id } as Preferences["display"] })}
          />
        ))}
      </SaveForm>
    </>
  );
}
