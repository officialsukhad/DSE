"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { QuestionBlock } from "../../contracts/assessment";
import type { Locale } from "../../i18n/locales";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import styles from "../publishing/publishing.module.css";
import { FileUpload, useUpload } from "./file-upload";
import type { BothBlocks } from "./question-form";
import { Picture } from "./question-text";
import question from "./question.module.css";

const maximumBlocks = 20;

type BothBlocksFieldProps = {
  /** The path of the text in the question or task. */
  name: string;
  label: string;
  help?: string;
  /** Not everything needs one. */
  isOptional?: boolean;
  languages: readonly Locale[];
  value: BothBlocks;
  onChange: (value: BothBlocks) => void;
  rows?: number;
  /** Files can be uploaded on this site now. */
  canAddPictures: boolean;
  /** Names the uploads of this text by identifiers. Its place in a list can change while a file is on its way. */
  uploadId: string;
};

/** One text with formulas and pictures, in each chosen language. */
export function BothBlocksField({ name, label, languages, value, onChange, uploadId, ...rest }: BothBlocksFieldProps) {
  const t = useTranslations("publishing");
  return (
    <div className={styles.pair}>
      {languages.map((language) => (
        <BlocksField
          key={language}
          {...rest}
          name={`${name}.${language}`}
          label={languages.length > 1 ? t("inLanguage", { field: label, language: t(`language.${language}`) }) : label}
          lang={language}
          value={value[language]}
          onChange={(blocks) => onChange({ ...value, [language]: blocks })}
          uploadId={`${uploadId} ${language}`}
        />
      ))}
    </div>
  );
}

type BlocksFieldProps = Omit<BothBlocksFieldProps, "languages" | "value" | "onChange"> & {
  lang: string;
  value: readonly QuestionBlock[];
  onChange: (value: QuestionBlock[]) => void;
};

function BlocksField({ name, label, help, isOptional = false, lang, value, onChange, rows = 3, canAddPictures, uploadId }: BlocksFieldProps) {
  const t = useTranslations();
  const [hasAsked, setIsAdding] = useState(false);
  // Also after this page was closed, or the item was saved for the first time, during the upload.
  const isAdding = useUpload(uploadId) !== undefined || hasAsked;
  // There is always a box to type in first.
  const blocks: readonly QuestionBlock[] = value[0]?.kind === "text" ? value : [{ kind: "text", text: "" }, ...value];
  const put = (index: number, block: QuestionBlock | null) => onChange(blocks.flatMap((other, place) => (place !== index ? [other] : block ? [block] : [])));
  // Empty texts are left out on saving, so a picture's place there can be an earlier one.
  const placeOf = (index: number) => blocks.slice(0, index).filter((block) => block.kind === "picture" || block.text.trim()).length;
  const hasPictures = blocks.some(({ kind }) => kind === "picture");
  return (
    <div className={question.blocks}>
      {blocks.map((block, index) =>
        block.kind === "text" ? (
          <TextField
            key={index}
            name={index === 0 ? name : `${name}.more.${index}`}
            label={index === 0 ? label : t("bank.moreText", { field: label })}
            {...(isOptional && index === 0 && { optional: t("form.optional") })}
            {...(help && index === 0 && { help })}
            lang={lang}
            rows={rows}
            value={block.text}
            onChange={(text) => put(index, { kind: "text", text })}
          />
        ) : (
          <div key={index} role="group" aria-label={`${label}, ${t("bank.picture")}`} className={question.pictureField}>
            <Picture fileId={block.fileId} alt={block.alt} />
            <TextField
              name={`${name}.${placeOf(index)}`}
              label={t("bank.pictureWords")}
              help={t("bank.pictureWordsHelp")}
              lang={lang}
              maxLength={500}
              value={block.alt}
              onChange={(alt) => put(index, { ...block, alt })}
            />
            <div className={styles.row}>
              <Button onPress={() => put(index, null)}>{t("bank.removePicture")}</Button>
              {index === blocks.length - 1 && blocks.length < maximumBlocks && (
                <Button onPress={() => onChange([...blocks, { kind: "text", text: "" }])}>{t("bank.addText")}</Button>
              )}
            </div>
          </div>
        ),
      )}
      {canAddPictures && blocks.length < maximumBlocks && (isAdding || !hasPictures || blocks.at(-1)?.kind === "text") && (
        <div>
          {isAdding ? (
            <FileUpload
              id={uploadId}
              purpose="questionPicture"
              label={t("bank.choosePicture")}
              onReady={({ id }) => {
                setIsAdding(false);
                onChange([...blocks, { kind: "picture", fileId: id, alt: "" }]);
              }}
            />
          ) : (
            <Button aria-label={t("bank.addPictureTo", { field: label })} onPress={() => setIsAdding(true)}>
              {t("bank.addPicture")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
