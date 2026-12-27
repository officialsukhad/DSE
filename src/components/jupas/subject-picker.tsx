"use client";

import { useTranslations } from "next-intl";
import { dseSubjects, type DseSubject } from "../../contracts/jupas";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { Select } from "../controls/select";

type SubjectPickerProps = { name: string; label: string; help?: string; empty: string; value: readonly DseSubject[]; onChange: (subjects: DseSubject[]) => void };

/** Some of the subjects of the examination, one after the other. */
export function SubjectPicker({ name, label, help, empty, value, onChange }: SubjectPickerProps) {
  const t = useTranslations();
  const nameOf = (subject: DseSubject) => t(`jupas.subjects.${subject}`);
  return (
    <div role="group" aria-label={label} className={commerce.stack}>
      <Select
        name={name}
        label={label}
        {...(help && { help })}
        placeholder={value.length === 0 ? empty : t("jupasData.addOne")}
        options={dseSubjects.filter((subject) => !value.includes(subject)).map((id) => ({ id, label: nameOf(id) }))}
        value={null}
        onChange={(id) => id && onChange([...value, id as DseSubject])}
      />
      {value.length > 0 && (
        <ul className={commerce.row} aria-label={t("jupasData.chosen", { label })}>
          {value.map((subject) => (
            <li key={subject}>
              <Button variant="outline" aria-label={t("jupasData.removeNamed", { name: nameOf(subject) })} onPress={() => onChange(value.filter((other) => other !== subject))}>
                {nameOf(subject)} <span aria-hidden="true">×</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
