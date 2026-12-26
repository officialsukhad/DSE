"use client";

import {
  TextField as AriaTextField,
  Input,
  TextArea,
  type TextFieldProps as AriaTextFieldProps,
} from "react-aria-components";
import { FieldLabel, FieldNotes, type FieldText } from "./field-text";
import styles from "./form.module.css";

type TextFieldProps = Omit<AriaTextFieldProps, "className" | "style" | "children"> &
  FieldText & {
    /** Lines to show. Leave out for a single line. */
    rows?: number;
  };

/** Set `type` and `autoComplete`, so phones show the right keyboard and password managers can fill it. */
export function TextField({ label, optional, help, rows, ...props }: TextFieldProps) {
  return (
    <AriaTextField {...props} className={styles.field!}>
      <FieldLabel label={label} {...(optional && { optional })} />
      {rows ? (
        <TextArea rows={rows} className={styles.box!} />
      ) : (
        <Input className={styles.box!} />
      )}
      <FieldNotes help={help} />
    </AriaTextField>
  );
}
