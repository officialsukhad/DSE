"use client";

import { Button as AriaButton, type ButtonProps as AriaButtonProps } from "react-aria-components";
import styles from "./button.module.css";
import focus from "./focus.module.css";

type ButtonProps = Omit<AriaButtonProps, "className" | "style"> & {
  /** Use one primary action per context. */
  variant?: "primary" | "outline" | "plain";
};

export function Button({ variant = "plain", ...props }: ButtonProps) {
  const look = variant === "plain" ? "" : styles[variant];
  return <AriaButton {...props} className={`${styles.button} ${focus.ring} ${look}`} />;
}
