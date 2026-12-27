"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { saveProfileRequestSchema, type CommunityProfile } from "../../contracts/community";
import { linkedPagePath } from "../../contracts/routes";
import { SaveForm } from "../account/save-form";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { useFormDraft } from "../commerce/use-form-draft";
import { Checkbox } from "../controls/checkbox";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { cleanWords } from "../learning/words";

/** Chooses the name that others see, and accepts the guidelines. */
export function ProfileForm({ profile, onSaved }: { profile: CommunityProfile; onSaved: () => void }) {
  const t = useTranslations("community");
  const all = useTranslations();
  const locale = useLocale();
  const request = useRequest();
  const mustAccept = profile.acceptedVersion < profile.guidelinesVersion;
  const { values, change, reset } = useFormDraft("community profile", { pseudonym: profile.pseudonym ?? "", accepts: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const body = { pseudonym: cleanWords(values.pseudonym), acceptedVersion: profile.guidelinesVersion };
    const checked = saveProfileRequestSchema.safeParse(body);
    const wrong = checked.success ? {} : errorsOfInput(all, checked.error, body);
    if (mustAccept && !values.accepts) wrong.accepts = t("mustAccept");
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    const result = await request.send({ method: "PUT", path: "/community/profile", body });
    if (result?.ok) {
      reset();
      onSaved();
    } else if (result?.failure.code === "VALIDATION_FAILED") {
      const refused = errorsOfReply(all, result.failure.fields);
      if (result.failure.fields.some(({ path, code }) => path === "pseudonym" && code === "ALREADY_USED")) refused.pseudonym = t("nameUsed");
      setErrors(refused);
    }
  };
  return (
    <SaveForm request={request} errors={errors} onSave={() => void save()} saveLabel={t(profile.pseudonym ? "saveName" : "join")}>
      <TextField name="pseudonym" label={t("name")} help={t("nameHelp")} autoComplete="off" maxLength={30} value={values.pseudonym} onChange={(pseudonym) => change({ pseudonym })} />
      {mustAccept && (
        <>
          <p>
            <Link href={linkedPagePath(locale, "policy", { policy: "community" })} target="_blank">
              {t("readGuidelines")}
            </Link>
          </p>
          <Checkbox name="accepts" label={t("accept")} isSelected={values.accepts} onChange={(accepts) => change({ accepts })} />
        </>
      )}
    </SaveForm>
  );
}

/** Shows what is inside only to someone who may write here now. Otherwise it says what is missing. */
export function MayWrite({ profile, onSaved, children }: { profile: CommunityProfile; onSaved: () => void; children: ReactNode }) {
  const t = useTranslations("community");
  const locale = useLocale();
  const until = profile.until && shownMoment(locale, profile.until);
  if (profile.guidelinesVersion === 0) return <p className={commerce.box}>{t("closed")}</p>;
  if (profile.state === "suspended") return <p className={`${commerce.box} ${commerce.warning}`}>{until ? t("suspendedUntil", { time: until }) : t("suspended")}</p>;
  if (!profile.pseudonym || profile.acceptedVersion < profile.guidelinesVersion) {
    return (
      <div className={commerce.box}>
        <p>{t(profile.pseudonym ? "newGuidelines" : "beforeFirst")}</p>
        <ProfileForm profile={profile} onSaved={onSaved} />
      </div>
    );
  }
  return (
    <>
      {profile.state === "limited" && <p className={`${commerce.box} ${commerce.warning}`}>{until ? t("limitedUntil", { time: until }) : t("limited")}</p>}
      {children}
    </>
  );
}
