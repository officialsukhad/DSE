"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { addSiteMediaRequestSchema, saveSiteMediaRequestSchema, siteMediaResponseSchema, siteMediaSchema, type SiteMedia } from "../../contracts/operations";
import type { FileRecord } from "../../contracts/materials";
import { SaveForm } from "../account/save-form";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { useRequest } from "../identity/use-request";
import { FileUpload } from "../learning/file-upload";
import { Action, ActionFields, type ActionField } from "../operations/action";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { NeedsPermission } from "../publishing/staff-frame";
import styles from "./media.module.css";

/** P29a. Pictures for articles, tutors and banners. */
export function MediaPage() {
  return (
    <NeedsPermission anyOf={["media.manage"]}>
      <Media />
    </NeedsPermission>
  );
}

function useMediaFields(): ActionField[] {
  const t = useTranslations("siteMedia");
  return [
    { name: "description.en", label: t("descriptionEn"), help: t("descriptionHelp"), isOptional: true, max: 300 },
    { name: "description.zh-HK", label: t("descriptionZh"), isOptional: true, max: 300 },
    { name: "credit", label: t("credit"), help: t("creditHelp"), isOptional: true, max: 200 },
  ];
}
const textsOf = (values: Record<string, string>) => ({
  description: { en: values["description.en"] ?? "", "zh-HK": values["description.zh-HK"] ?? "" },
  credit: values.credit ?? "",
});

function Media() {
  const t = useTranslations("siteMedia");
  const [said, setSaid] = useState("");
  const [round, setRound] = useState(0);
  const changed = (words: string) => {
    setSaid(words);
    setRound((count) => count + 1);
  };
  return (
    <PageFrame title={t("title")} intro={t("intro")} isWide>
      <Said>{said}</Said>
      <Section title={t("add")}>
        <AddPicture onAdded={() => changed(t("added"))} />
      </Section>
      <Section title={t("all")}>
        <StaffList
          key={round}
          path="/site-media"
          reply={siteMediaResponseSchema}
          label={t("all")}
          empty={t("none")}
          searchHelp={t("searchHelp")}
          choices={[{ key: "archived", label: t("show"), unchosen: t("inUse"), options: [{ id: "true", label: t("archivedOnes") }] }]}
        >
          {(picture) => <Picture key={picture.id} picture={picture} onChanged={changed} />}
        </StaffList>
      </Section>
    </PageFrame>
  );
}

const noTexts = { "description.en": "", "description.zh-HK": "", credit: "", fileId: "", fileName: "" };

function AddPicture({ onAdded }: { onAdded: () => void }) {
  const t = useTranslations();
  const fields = useMediaFields();
  const { values, change, reset } = useFormDraft<Record<string, string>>("site media", noTexts);
  const request = useRequest();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [take] = useState(() => (file: FileRecord) => change({ fileId: file.id, fileName: file.name }));
  if (!values.fileId) {
    return (
      <>
        <p>{t("siteMedia.rights")}</p>
        <FileUpload id="site picture" purpose="sitePicture" label={t("siteMedia.choose")} onReady={take} />
      </>
    );
  }
  const save = async () => {
    const texts = textsOf(values);
    const body = { fileId: values.fileId, ...texts };
    const parsed = addSiteMediaRequestSchema.safeParse(body);
    const wrong = { ...(!parsed.success && errorsOfInput(t, parsed.error, body)), ...oneSided(texts.description, t("siteMedia.bothLanguages")) };
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    const result = await request.send({ method: "POST", path: "/site-media", body, reply: siteMediaSchema, isKeyed: true });
    if (result?.ok) {
      reset();
      onAdded();
    } else if (result?.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(t, result.failure.fields));
  };
  return (
    <>
      <p>{t("siteMedia.ready", { name: values.fileName ?? "" })}</p>
      <SaveForm request={request} errors={errors} onSave={() => void save()} saveLabel={t("siteMedia.save")} after={<Button onPress={reset}>{t("siteMedia.other")}</Button>}>
        <ActionFields fields={fields} values={values} change={change} />
      </SaveForm>
    </>
  );
}

const oneSided = ({ en, "zh-HK": zh }: SiteMedia["description"], words: string): Record<string, string> => (!en === !zh ? {} : { [en ? "description.zh-HK" : "description.en"]: words });

/** Words in one language only would leave out half of the readers. */
const saveSchema = saveSiteMediaRequestSchema.superRefine(({ description }, context) => {
  for (const path of Object.keys(oneSided(description, "-"))) context.addIssue({ code: "custom", path: path.split("."), message: "both languages" });
});

function Picture({ picture, onChanged }: { picture: SiteMedia; onChanged: (words: string) => void }) {
  const t = useTranslations("siteMedia");
  const fields = useMediaFields();
  const { id, version, url, width, height, description, credit, usedIn, archived } = picture;
  const name = description.en || t("noDescription");
  const path = `/site-media/${encodeURIComponent(id)}` as const;
  const put = (values: Record<string, string>, isArchived: boolean) => ({ method: "PUT" as const, path, body: { version, ...textsOf(values), archived: isArchived } });
  const now = { "description.en": description.en, "description.zh-HK": description["zh-HK"], credit };
  const shared = { schema: saveSchema, reply: siteMediaSchema, named: name, onOutdated: () => onChanged(t("changedElsewhere")) };
  return (
    <li className={commerce.item}>
      <div className={styles.row}>
        {/* The picture is public and never changes. Its words stand beside it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="" width={width} height={height} loading="lazy" className={styles.picture} />
        <div className={commerce.stack}>
          <p>
            <strong>{name}</strong>
          </p>
          {description["zh-HK"] && <p lang="zh-HK">{description["zh-HK"]}</p>}
          <p className={commerce.note}>{t("size", { width, height })} {credit && t("creditIs", { credit })}</p>
          <p className={commerce.row}>
            <StateBadge>{t("usedIn", { count: usedIn })}</StateBadge>
            {archived && <StateBadge look="wait">{t("archived")}</StateBadge>}
          </p>
        </div>
      </div>
      <div className={commerce.row}>
        <Action {...shared} id={`media ${id}`} label={t("change")} fields={fields} start={now} call={(values) => put(values, archived)} onDone={() => onChanged(t("saved"))} />
        <Action {...shared} id={`media state ${id}`} label={t(archived ? "bringBack" : "archive")} call={() => put(now, !archived)} onDone={() => onChanged(t(archived ? "broughtBack" : "archivedNow"))} />
      </div>
      {!archived && usedIn > 0 && <p className={commerce.note}>{t("archiveHelp")}</p>}
    </li>
  );
}
