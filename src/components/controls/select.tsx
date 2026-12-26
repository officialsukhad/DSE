"use client";

import {
  Select as AriaSelect,
  Button,
  ListBox,
  ListBoxItem,
  Popover,
  SelectValue,
  type SelectProps as AriaSelectProps,
} from "react-aria-components";
import { FieldLabel, FieldNotes, type FieldText } from "./field-text";
import focus from "./focus.module.css";
import styles from "./form.module.css";
import menu from "./menu.module.css";

type Option = { id: string; label: string };

type SelectProps = Omit<AriaSelectProps<Option>, "className" | "style" | "children" | "placeholder"> &
  FieldText & {
    /** Shown until something is chosen. */
    placeholder: string;
    options: readonly Option[];
  };

/** One choice from a short list. Typing a letter jumps to a match. It cannot be opened until there is something to choose. */
export function Select({ label, optional, help, options, isDisabled = false, ...props }: SelectProps) {
  return (
    <AriaSelect {...props} isDisabled={isDisabled || options.length === 0} className={styles.field!}>
      <FieldLabel label={label} {...(optional && { optional })} />
      <Button className={`${styles.box} ${styles.select} ${focus.ring}`}>
        <SelectValue className={styles.value!} />
        <svg aria-hidden="true" viewBox="0 0 24 24" className={styles.arrow}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </Button>
      <FieldNotes help={help} />
      <Popover className={`${menu.popover} ${styles.options}`} containerPadding={12}>
        <ListBox items={options} className={menu.menu!}>
          {({ id, label }) => (
            <ListBoxItem id={id} textValue={label} className={`${menu.item} ${styles.option}`}>
              {label}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </AriaSelect>
  );
}
