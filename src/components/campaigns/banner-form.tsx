"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { bannerPlaces, createBannerRequestSchema, managedBannerSchema, saveBannerRequestSchema, type Banner, type ManagedBanner } from "../../contracts/campaigns";
import { siteMediaResponseSchema, type SiteMedia } from "../../contracts/operations";
import { locales, type Locale } from "../../i18n/locales";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { KeptForm } from "../learning/kept-form";
import { errorsOfInput, errorsOfReply, wholeNumber } from "../operations/errors";
import { BothField } from "../publishing/fields";
import { focusField } from "../publishing/problem-list";
import { useAll } from "../publishing/use-all";
import { useDraft } from "../publishing/use-draft";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { BannerView } from "./banner-view";
import styles from "./banner.module.css";
import { TargetFields, targetForm, targetOf } from "./target";

/** The pictures of the site, for those who choose them. `items` is null while they are read and for everyone else. */
export function usePictures() {
  const viewer = useWorkspaceViewer();
  const canChoose = Boolean(viewer?.permissions.includes("media.manage") || viewer?.permissions.includes("campaign.manage"));
  return { canChoose, ...useAll(canChoose ? "/site-media" : null, siteMediaResponseSchema) };
}
export type Pictures = ReturnType<typeof usePictures>;

const pictureIn = (locale: Locale, pictures: Pictures, id: string | null): Banner["picture"] => {
  const picture = pictures.items?.find((one) => one.id === id);
  return picture ? { url: picture.url, width: picture.width, height: picture.height, description: picture.description[locale] } : null;
};

type Looks = Pick<ManagedBanner, "place" | "title" | "words" | "button" | "mediaId" | "phoneMediaId">;

/** The banner as people will see it: both languages, on a wide and on a narrow screen. */
export function BannerPreviews({ banner, pictures }: { banner: Looks; pictures: Pictures }) {
  const t = useTranslations("campaigns");
  const { place, title, words, button, mediaId, phoneMediaId } = banner;
  const isUnseen = (id: string | null) => id !== null && !pictures.items?.some((one) => one.id === id);
  return (
    <div className={styles.previews}>
      {(isUnseen(mediaId) || isUnseen(phoneMediaId)) && <p className={commerce.note}>{t(pictures.canChoose ? "pictureUnread" : "pictureUnseen")}</p>}
      {locales.map((locale) =>
        (["wide", "phone"] as const).map((width) => (
          <figure key={`${locale} ${width}`} className={width === "phone" ? styles.phone : undefined}>
            <figcaption className={commerce.note}>{t(`preview.${width}`, { language: t(`languages.${locale}`) })}</figcaption>
            <BannerView
              lang={locale}
              title={title[locale] || "–"}
              words={words[locale]}
              picture={pictureIn(locale, pictures, mediaId)}
              phonePicture={pictureIn(locale, pictures, phoneMediaId)}
              isStrip={place === "strip"}
              action={button[locale] && <span className={place === "strip" ? styles.looksLikeLink : commerce.action}>{button[locale]}</span>}
            />
          </figure>
        )),
      )}
    </div>
  );
}

const both = { en: "", "zh-HK": "" };
const formOf = (banner: ManagedBanner | null) => ({
  place: banner?.place ?? ("homeTop" as ManagedBanner["place"]),
  priority: String(banner?.priority ?? 50),
  title: banner?.title ?? both,
  words: banner?.words ?? both,
  button: banner?.button ?? both,
  mediaId: banner?.mediaId ?? null,
  phoneMediaId: banner?.phoneMediaId ?? null,
  target: targetForm(banner?.target ?? { kind: "none" }),
  archived: banner?.archived ?? false,
});

type BannerFormProps = {
  banner: ManagedBanner | null;
  campaignId: string;
  pictures: Pictures;
  onSaved: (banner: ManagedBanner) => void;
  onOutdated: () => void;
  onClose: () => void;
};

export function BannerForm({ banner, campaignId, pictures, onSaved, onOutdated, onClose }: BannerFormProps) {
  const t = useTranslations("campaigns");
  const all = useTranslations();
  const work = useDraft(`banner ${banner?.id ?? `new ${campaignId}`}`, banner?.version ?? 0, formOf(banner));
  const { form, change } = work;
  const request = useRequest();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const { target, archived, priority, ...texts } = form;
    const body = {
      ...texts,
      campaignId,
      priority: wholeNumber(priority),
      target: targetOf(target),
      ...(banner && { version: banner.version, archived }),
    };
    const checked = (banner ? saveBannerRequestSchema : createBannerRequestSchema).safeParse(body);
    const wrong = checked.success ? {} : errorsOfInput(all, checked.error, body);
    for (const locale of locales) if (target.kind !== "none" && !form.button[locale].trim()) wrong[`button.${locale}`] = t("needsButton");
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return focusField(Object.keys(wrong)[0]!);
    const result = await request.send({ method: banner ? "PUT" : "POST", path: banner ? `/managed-banners/${encodeURIComponent(banner.id)}` : "/managed-banners", body, reply: managedBannerSchema, isKeyed: !banner });
    if (!result) return;
    if (result.ok) {
      work.drop();
      return onSaved(result.data);
    }
    if (result.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields.map((field) => (field.path === "target" ? { ...field, path: "target.slug" } : field))));
    if (result.failure.code === "CONFLICT") onOutdated();
  };
  return (
    <KeptForm
      work={work}
      request={{ ...request, isGone: false, save }}
      errors={errors}
      label={t("saveBanner")}
      onSave={() => void save()}
      onClose={onClose}
      other={banner && <BannerPreviews banner={banner} pictures={pictures} />}
    >
      <div className={commerce.fields}>
        <Select name="place" label={t("place")} placeholder={all("shared.choose")} options={bannerPlaces.map((id) => ({ id, label: t(`places.${id}`) }))} value={form.place} onChange={(place) => change({ place: place as ManagedBanner["place"] })} />
        <TextField name="priority" label={t("priority")} help={t("priorityHelp")} inputMode="numeric" value={form.priority} onChange={(priority) => change({ priority })} />
      </div>
      <BothField name="title" label={t("bannerTitle")} value={form.title} onChange={(title) => change({ title })} />
      <BothField name="words" label={t("words")} rows={3} value={form.words} onChange={(words) => change({ words })} />
      <TargetFields value={form.target} onChange={(target) => change({ target })} />
      <BothField name="button" label={t("button")} help={t("buttonHelp")} value={form.button} onChange={(button) => change({ button })} />
      <PictureField name="mediaId" label={t("picture")} none={t("ownDrawing")} pictures={pictures} value={form.mediaId} onChange={(mediaId) => change({ mediaId })} />
      <PictureField name="phoneMediaId" label={t("phonePicture")} none={t("samePicture")} pictures={pictures} value={form.phoneMediaId} onChange={(phoneMediaId) => change({ phoneMediaId })} />
      {banner && <Checkbox name="archived" label={t("archive")} help={t("archiveHelp")} isSelected={form.archived} onChange={(archived) => change({ archived })} />}
      <section aria-label={t("looks")}>
        <h3>{t("looks")}</h3>
        <BannerPreviews banner={form} pictures={pictures} />
      </section>
    </KeptForm>
  );
}

const noPicture = "-";
type PictureFieldProps = { name: string; label: string; none: string; pictures: Pictures; value: string | null; onChange: (id: string | null) => void };

function PictureField({ name, label, none, pictures: { canChoose, items, hasFailed, reload }, value, onChange }: PictureFieldProps) {
  const t = useTranslations("campaigns");
  const all = useTranslations();
  const locale = useLocale();
  if (!canChoose) return name === "mediaId" ? <p className={commerce.note}>{t("pictureByContent")}</p> : null;
  const nameOf = (one: SiteMedia) => one.description[locale] || t("unnamedPicture", { width: one.width, height: one.height });
  const options = [{ id: noPicture, label: none }, ...(items ?? []).filter((one) => !one.archived || one.id === value).map((one) => ({ id: one.id, label: nameOf(one) }))];
  if (value && !options.some(({ id }) => id === value)) options.push({ id: value, label: t("chosenPicture") });
  return (
    <div className={commerce.stack}>
      <Select name={name} label={label} help={hasFailed ? t("noList") : t("pictureHelp")} placeholder={none} options={options} value={value ?? noPicture} onChange={(id) => onChange(id === noPicture || id === null ? null : String(id))} />
      {hasFailed && (
        <div>
          <Button variant="outline" onPress={reload}>
            {all("action.tryAgain")}
          </Button>
        </div>
      )}
    </div>
  );
}
