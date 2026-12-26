"use client";

import { useEffect, useRef } from "react";
import { Button } from "../controls/button";
import type { Problem } from "./problems";
import styles from "./publishing.module.css";

type ProblemListProps = {
  title: string;
  problems: readonly Problem[];
  /** Opens the part of the form with this field. Left out where there is no form. */
  onOpen?: ((name: string) => void) | undefined;
};

/** What to correct, each with a way to its field. It takes the focus, because it answers the button just pressed. */
export function ProblemList({ title, problems, onOpen }: ProblemListProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (problems.length > 0) box.current?.focus();
  }, [problems]);
  if (problems.length === 0) return null;
  return (
    <div ref={box} role="group" aria-label={title} tabIndex={-1} className={`${styles.box} ${styles.wrong}`}>
      <strong>{title}</strong>
      <ul>
        {problems.map(({ name, label, message }) => (
          <li key={name}>
            {onOpen ? <Button onPress={() => onOpen(name)}>{label}</Button> : <strong>{label}</strong>} {message}
          </li>
        ))}
      </ul>
    </div>
  );
}

export const errorsOf = (problems: readonly Problem[]): Record<string, string> =>
  Object.fromEntries(problems.map(({ name, message }) => [name, message]));

/** The button that adds the first item of an empty list. */
export const addButtonId = (list: string) => `add-${list}`;

/** Focuses a field once it is on the page. */
export function focusField(name: string) {
  const field = document.getElementsByName(name)[0] ?? document.getElementById(addButtonId(name));
  field?.focus();
  field?.scrollIntoView({ block: "center" });
}
