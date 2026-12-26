"use client";

import { CheckboxGroup as AriaCheckboxGroup, type CheckboxGroupProps as AriaCheckboxGroupProps } from "react-aria-components";
import { Checkbox } from "./checkbox";
import { FieldLabel, FieldNotes, type FieldText } from "./field-text";
import styles from "./form.module.css";

type CheckboxGroupProps = Omit<AriaCheckboxGroupProps, "className" | "style" | "children"> &
  FieldText & { options: readonly { id: string; label: string }[] };

/** Any number of choices from a short list. */
export function CheckboxGroup({ label, optional, help, options, ...props }: CheckboxGroupProps) {
  return (
    <AriaCheckboxGroup {...props} className={styles.field!}>
      <FieldLabel label={label} {...(optional && { optional })} />
      {options.map(({ id, label }) => (
        <Checkbox key={id} value={id} label={label} />
      ))}
      <FieldNotes help={help} />
    </AriaCheckboxGroup>
  );
}
