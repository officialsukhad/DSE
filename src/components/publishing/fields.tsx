"use client";

import { useTranslations } from "next-intl";
import { artworks } from "../../contracts/catalogue";
import { locales } from "../../i18n/locales";
import { Artwork } from "../catalogue/artwork";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import type { Both } from "./form-values";
import styles from "./publishing.module.css";

type BothFieldProps = {
  /** The path of the field in the draft. */
  name: string;
  label: string;
  help?: string;
  value: Both;
  onChange: (value: Both) => void;
  /** Lines to show. More than one still makes one line of text, unless `isLong`. */
  rows?: number;
  /** Text with paragraphs, headings and lists. */
  isLong?: boolean;
};

/** One text in English and in Chinese, side by side where there is room. */
export function BothField({ name, label, help, value, onChange, rows, isLong = false }: BothFieldProps) {
  const t = useTranslations("publishing");
  return (
    <div className={styles.pair}>
      {locales.map((language) => (
        <TextField
          key={language}
          name={`${name}.${language}`}
          label={t("inLanguage", { field: label, language: t(`language.${language}`) })}
          lang={language}
          help={isLong ? t("textHelp") : help}
          {...((rows ?? isLong) && { rows: rows ?? 10 })}
          value={value[language]}
          onChange={(text) => onChange({ ...value, [language]: isLong ? text : text.replaceAll(/\s*\n\s*/g, " ") })}
        />
      ))}
    </div>
  );
}

type SlugFieldProps = { value: string; isFixed: boolean; onChange: (value: string) => void };

export function SlugField({ value, isFixed, onChange }: SlugFieldProps) {
  const t = useTranslations("publishing");
  return (
    <TextField
      name="slug"
      label={t("address")}
      help={t(isFixed ? "addressFixed" : "addressHelp")}
      isReadOnly={isFixed}
      autoComplete="off"
      spellCheck="false"
      value={value}
      onChange={onChange}
    />
  );
}

type ArtworkName = (typeof artworks)[number];

export function ArtworkField({ value, onChange }: { value: ArtworkName; onChange: (value: ArtworkName) => void }) {
  const t = useTranslations("publishing");
  return (
    <div className={styles.pair}>
      <Select
        name="artwork"
        label={t("drawing")}
        placeholder={t("choose")}
        options={artworks.map((id) => ({ id, label: t(`artwork.${id}`) }))}
        value={value}
        onChange={(key) => onChange(key as ArtworkName)}
      />
      <Artwork name={value} className={styles.art!} />
    </div>
  );
}

export type Choice = { id: string; label: string };

type PickSeveralProps = {
  name: string;
  label: string;
  help?: string;
  /** Null while they are being read. */
  choices: readonly Choice[] | null;
  hasFailed: boolean;
  value: readonly string[];
  maximum: number;
  onChange: (value: string[]) => void;
};

/** Several from a long list, in the order they were added. */
export function PickSeveral({ name, label, help, choices, hasFailed, value, maximum, onChange }: PickSeveralProps) {
  const t = useTranslations("publishing");
  const nameOf = (id: string) => choices?.find((choice) => choice.id === id)?.label ?? (choices ? t("notInList") : "…");
  const free = choices?.filter(({ id }) => !value.includes(id)) ?? [];
  return (
    <div className={styles.stack}>
      <Select
        name={name}
        label={label}
        help={hasFailed ? t("choicesFailed") : help}
        placeholder={t(free.length > 0 ? "chooseMore" : "noneChosen")}
        options={free}
        isDisabled={free.length === 0 || value.length >= maximum}
        value={null}
        onChange={(key) => key !== null && onChange([...value, String(key)])}
      />
      {value.length > 0 && (
        <ul aria-label={label} className={styles.list}>
          {value.map((id) => (
            <li key={id} className={styles.row}>
              {nameOf(id)}
              <Button
                variant="outline"
                aria-label={t("removeNamed", { name: nameOf(id) })}
                onPress={() => onChange(value.filter((other) => other !== id))}
              >
                <span aria-hidden="true">×</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Puts the items of a contract list into choices, with its wording. */
export const choicesOf = <Id extends string>(ids: readonly Id[], label: (id: Id) => string): Choice[] =>
  ids.map((id) => ({ id, label: label(id) }));
