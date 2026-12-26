import type { ReactNode } from "react";
import { FieldError, Label, Text } from "react-aria-components";
import styles from "./form.module.css";

export type FieldText = {
  label: ReactNode;
  /** The word "Optional". Give it to fields that may stay empty, and `isRequired` to the others. */
  optional?: string;
  help?: ReactNode;
};

export function FieldLabel({ label, optional }: FieldText) {
  return (
    <Label className={styles.label!}>
      {label}
      {optional && <span className={styles.optional}> ({optional})</span>}
    </Label>
  );
}

/** Screen readers read both with the field. */
export function FieldNotes({ help }: Pick<FieldText, "help">) {
  return (
    <>
      {help && (
        <Text slot="description" className={styles.help!}>
          {help}
        </Text>
      )}
      <FieldError className={styles.error!} />
    </>
  );
}
