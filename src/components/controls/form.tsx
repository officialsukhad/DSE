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

/** Shows each error at its field and moves to the first one. An error goes as soon as its field is changed. */
export function Form({ errors, ...props }: FormProps) {
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!errors || Object.keys(errors).length === 0) return;
    form.current?.querySelector<HTMLElement>("[data-invalid] :is(input, textarea, button)")?.focus();
  }, [errors]);

  // A field normally drops its error when it is left. Pressing a button leaves the field, so the button would
  // move up from under the pointer and the press would be lost. This drops the error while typing instead.
  useEffect(() => {
    const element = form.current;
    const dropError = ({ target }: Event) => {
      if (target instanceof HTMLElement && target.closest("[data-invalid]")) {
        target.dispatchEvent(new Event("change", { bubbles: true }));
      }
    };
    element?.addEventListener("input", dropError);
    return () => element?.removeEventListener("input", dropError);
  }, []);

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
