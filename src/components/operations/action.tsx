"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import type { z } from "zod";
import commerce from "../commerce/commerce.module.css";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Form } from "../controls/form";
import { HoldButton } from "../controls/hold-button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import type { Failure } from "../identity/api-client";
import { ConfirmIdentity, needsConfirming } from "../identity/confirm-identity";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { cleanWords } from "../learning/words";
import { errorsOfInput, errorsOfReply } from "./errors";

export type ActionField = {
  name: string;
  label: string;
  help?: string;
  isOptional?: boolean;
  /** Text on one line without it. */
  kind?: "long" | "number" | "money" | "date" | "time" | "moment" | "choice" | "yesNo";
  options?: readonly { id: string; label: string }[];
  max?: number;
};
export type ActionValues = Record<string, string>;

type ActionCall = { method?: "POST" | "PUT" | "DELETE"; path: `/${string}`; body?: unknown };
type ActionProps<Reply> = {
  /** Unique on the page, with the record it is about. What is typed is kept under it. */
  id: string;
  label: string;
  /** Names the record as well, where several of these stand on one page. */
  named?: string;
  intro?: ReactNode;
  fields?: readonly ActionField[];
  start?: ActionValues;
  /** The request for what is typed. Texts come trimmed, and an optional empty one is "". */
  call: (values: ActionValues) => ActionCall;
  schema?: z.ZodType;
  reply?: z.ZodType<Reply>;
  /** For a change to many people, money or data: it is held down to confirm. */
  isHeld?: boolean;
  variant?: "primary" | "outline";
  isDisabled?: boolean;
  /** Something else opened it, and `onClose` closes it again. */
  isOpenAtOnce?: boolean;
  onClose?: () => void;
  /** The reply is a file, which `onDone` gets as text. */
  isText?: boolean;
  onDone: (reply: Reply, values: ActionValues) => void;
  /** The record changed or is gone since. Read it again: what was typed stays. */
  onOutdated?: () => void;
  /** Words for a refusal that this action can explain better. */
  explain?: (failure: Failure) => string | undefined;
  /** Words at a field whose value is well formed, but does not fit the others. */
  misfit?: string;
};

/**
 * One action on one record: a button, then its fields, then the request. It asks for the password when the server does,
 * says nothing before the reply, and keeps the typed text whatever goes wrong.
 */
export function Action<Reply = undefined>({ id, label, named, intro, fields = [], start = {}, call, schema, reply, isText = false, isHeld = false, variant = "outline", isDisabled = false, isOpenAtOnce = false, onClose, onDone, onOutdated, explain, misfit }: ActionProps<Reply>) {
  const t = useTranslations();
  const empty = Object.fromEntries(fields.map(({ name, kind, options, isOptional }) => [name, start[name] ?? (kind === "yesNo" ? "no" : kind === "choice" && !isOptional && options?.length === 1 ? options[0]!.id : "")]));
  const { values, change, reset } = useFormDraft<ActionValues>(`action ${id}`, { ...empty, isOpen: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isOutdated, setIsOutdated] = useState(false);
  const request = useRequest();
  const { failure, isPending, waitSeconds } = request;
  const hasSteps = fields.length > 0 || intro !== undefined || isHeld;
  const name = named ? `${label}: ${named}` : label;

  const run = async () => {
    setIsOutdated(false);
    const typed: ActionValues = {};
    const missing: Record<string, string> = {};
    for (const { name: field, isOptional } of fields) {
      typed[field] = cleanWords(values[field] ?? "");
      if (!typed[field] && !isOptional) missing[field] = t("form.required");
    }
    const { method = "POST", path, body } = call(typed);
    const checked = schema?.safeParse(body);
    const wrong = checked && !checked.success ? { ...errorsOfInput(t, checked.error, body, misfit), ...missing } : missing;
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    const result = await request.send<Reply>({ method, path, ...(body !== undefined && { body }), ...(reply && { reply }), ...(isText && { isText }), isKeyed: method === "POST" });
    if (!result) return;
    if (result.ok) {
      reset();
      return onDone(result.data, typed);
    }
    if (result.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(t, result.failure.fields));
    if (onOutdated && ["CONFLICT", "NOT_FOUND"].includes(result.failure.code) && !explain?.(result.failure)) {
      request.setFailure(null);
      setIsOutdated(true);
      onOutdated();
    }
  };
  if (needsConfirming(failure)) {
    return (
      <div className={commerce.box}>
        <ConfirmIdentity request={request} onConfirmed={() => void run()} />
      </div>
    );
  }
  const own = failure && explain?.(failure);
  /** A problem with something that has no field here still has to be said. */
  const other = Object.entries(errors).filter(([path]) => !fields.some((field) => field.name === path));
  const problem = (
    <>
      {isOutdated && <p role="alert">{t("shared.changedElsewhere")}</p>}
      {own ? <p role="alert">{own}</p> : <FormProblem failure={failure?.code === "VALIDATION_FAILED" && other.length === 0 && Object.keys(errors).length > 0 ? null : failure} waitSeconds={waitSeconds} />}
    </>
  );
  if (!hasSteps) {
    return (
      <div>
        {problem}
        <Button variant={variant} aria-label={name} isBusy={isPending} isDisabled={isDisabled || waitSeconds > 0} onPress={() => void run()}>
          {label}
        </Button>
      </div>
    );
  }
  if (!values.isOpen && !isOpenAtOnce) {
    return (
      <div>
        <Button variant={variant} aria-label={name} isDisabled={isDisabled} onPress={() => change({ isOpen: "yes" })}>
          {label}
        </Button>
      </div>
    );
  }
  const close = () => {
    reset();
    setErrors({});
    setIsOutdated(false);
    request.setFailure(null);
    onClose?.();
  };
  return (
    <div role="group" aria-label={name} className={commerce.box}>
      {typeof intro === "string" ? <p>{intro}</p> : intro}
      {problem}
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          if (!isHeld) void run();
        }}
      >
        <ActionFields fields={fields} values={values} change={change} hasFocus />
        <div className={commerce.row}>
          {isHeld ? (
            <HoldButton label={t("shared.hold", { action: label })} question={t("shared.holdQuestion", { action: name })} yes={label} no={t("action.cancel")} isBusy={isPending} isDisabled={waitSeconds > 0} onConfirm={() => void run()} />
          ) : (
            <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
              {label}
            </Button>
          )}
          <Button onPress={close}>{t("action.cancel")}</Button>
        </div>
      </Form>
    </div>
  );
}

type ActionFieldsProps = { fields: readonly ActionField[]; values: ActionValues; change: (part: ActionValues) => void; hasFocus?: boolean };

export function ActionFields({ fields, values, change, hasFocus = false }: ActionFieldsProps) {
  const t = useTranslations();
  return fields.map(({ name, label, help, isOptional = false, kind, options = [], max }, index) => {
    const text = { name, label, ...(help && { help }), ...(isOptional && kind !== "yesNo" && { optional: t("form.optional") }) };
    const value = values[name] ?? "";
    if (kind === "yesNo") return <Checkbox key={name} name={name} label={label} {...(help && { help })} isSelected={value === "yes"} onChange={(isOn) => change({ [name]: isOn ? "yes" : "no" })} />;
    if (kind === "choice") {
      const choices = isOptional ? [{ id: "-", label: t("shared.none") }, ...options] : options;
      return <Select key={name} {...text} placeholder={t("shared.choose")} options={choices} value={value || (isOptional ? "-" : null)} onChange={(id) => change({ [name]: id === "-" || id === null ? "" : String(id) })} />;
    }
    return (
      <TextField
        key={name}
        {...text}
        autoFocus={hasFocus && index === 0}
        {...(kind === "long" && { rows: 3 })}
        {...(kind === "number" && { inputMode: "numeric" as const })}
        {...(kind === "money" && { inputMode: "decimal" as const })}
        {...(kind === "date" && { type: "date" as const })}
        {...(kind === "time" && { type: "time" as const })}
        {...(kind === "moment" && { type: "datetime-local" as const })}
        {...(max && { maxLength: max })}
        value={value}
        onChange={(typed) => change({ [name]: typed })}
      />
    );
  });
}
