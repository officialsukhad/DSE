"use client";

import {
  CheckboxButton,
  CheckboxField,
  type CheckboxFieldProps as AriaCheckboxFieldProps,
} from "react-aria-components";
import { FieldNotes, type FieldText } from "./field-text";
import styles from "./form.module.css";

type CheckboxProps = Omit<AriaCheckboxFieldProps, "className" | "style" | "children"> &
  Pick<FieldText, "label" | "help">;

/** A choice that is submitted with a form. Use a switch for one that takes effect at once. */
export function Checkbox({ label, help, ...props }: CheckboxProps) {
  return (
    <CheckboxField {...props} className={styles.field!}>
      <CheckboxButton className={styles.checkbox!}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className={styles.tick}>
          <path d="m5 12 5 5 9-10" />
        </svg>
        <span>{label}</span>
      </CheckboxButton>
      <FieldNotes help={help} />
    </CheckboxField>
  );
}
