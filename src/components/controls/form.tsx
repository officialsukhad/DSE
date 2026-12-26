"use client";

import { useEffect, useRef } from "react";
import { Form as AriaForm, type FormProps as AriaFormProps } from "react-aria-components";
import styles from "./form.module.css";

type FormProps = Omit<
  AriaFormProps,
  "className" | "style" | "validationErrors" | "validationBehavior"
> & {
  /** Wording for each field that is wrong, by the field's `name`. Pass a new object after each submit. */
  errors?: Readonly<Record<string, string>>;
};

/** Shows each error at its field and moves to the first one. An error goes once its field is changed and left. */
export function Form({ errors, ...props }: FormProps) {
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!errors || Object.keys(errors).length === 0) return;
    form.current?.querySelector<HTMLElement>("[data-invalid] :is(input, textarea, button)")?.focus();
  }, [errors]);

  return (
    <AriaForm
      {...props}
      ref={form}
      className={styles.form!}
      validationBehavior="aria"
      {...(errors && { validationErrors: errors })}
    />
  );
}
