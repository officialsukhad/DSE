"use client";

import { useState } from "react";
import { TextField as AriaTextField, Input, type TextFieldProps as AriaTextFieldProps } from "react-aria-components";
import { Button } from "./button";
import { FieldLabel, FieldNotes, type FieldText } from "./field-text";
import styles from "./form.module.css";

type PasswordFieldProps = Omit<AriaTextFieldProps, "className" | "style" | "children" | "type" | "autoComplete"> &
  Pick<FieldText, "label" | "help"> & {
    /** Tells password managers whether to fill in the saved password or offer a new one. */
    autoComplete: "current-password" | "new-password";
    showLabel: string;
    hideLabel: string;
  };

/** A password that the person can choose to see. It is hidden again whenever the page opens. */
export function PasswordField({ label, help, showLabel, hideLabel, ...props }: PasswordFieldProps) {
  const [isShown, setIsShown] = useState(false);
  return (
    <AriaTextField {...props} type={isShown ? "text" : "password"} className={styles.field!}>
      <FieldLabel label={label} />
      <div className={styles.withButton}>
        <Input className={styles.box!} spellCheck={false} autoCapitalize="none" />
        {/* No slot, so the field's own label is not given to the button. */}
        <Button slot={null} variant="outline" onPress={() => setIsShown(!isShown)}>
          {isShown ? hideLabel : showLabel}
        </Button>
      </div>
      <FieldNotes help={help} />
    </AriaTextField>
  );
}
