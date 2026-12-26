"use client";

import { Button as AriaButton, type ButtonProps as AriaButtonProps } from "react-aria-components";
import styles from "./button.module.css";
import focus from "./focus.module.css";

type ButtonProps = Omit<AriaButtonProps, "className" | "style"> & {
  /** Use one primary action per context. */
  variant?: "primary" | "outline" | "plain";
  /** Its request is running. It keeps focus, and the caller ignores more presses. */
  isBusy?: boolean;
};

export function Button({ variant = "plain", isBusy = false, ...props }: ButtonProps) {
  const look = variant === "plain" ? "" : styles[variant];
  return (
    <AriaButton
      {...props}
      data-busy={isBusy || undefined}
      className={`${styles.button} ${focus.ring} ${look}`}
    />
  );
}
