"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { decideOrderRequestSchema, decisionKinds, migrationOrderSchema, type MigrationOrder } from "../../contracts/migration";
import { SaveForm } from "../account/save-form";
import commerce from "../commerce/commerce.module.css";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { LearnerSearch } from "../learners/learner-search";
import { cleanWords } from "../learning/words";
import { errorsOfInput, errorsOfReply } from "../operations/errors";

const empty = { isOpen: "", kind: "", learnerId: "", email: "", sourceNumber: "", reason: "" };
type Typed = typeof empty;

function decisionOf({ kind, learnerId, email, sourceNumber }: Typed) {
  if (kind === "learner") return { kind, learnerId };
  if (kind === "invite") return { kind, email: email.trim() };
  if (kind === "sameAs") return { kind, sourceNumber: cleanWords(sourceNumber) };
  return { kind };
}

/** The request holds the decision one level down, and the form does not. */
const inForm = (errors: Record<string, string>) => Object.fromEntries(Object.entries(errors).map(([path, words]) => [path.replace(/^decision\./, ""), words]));

type DecideOrderProps = { order: MigrationOrder; onDecided: (next: MigrationOrder) => void; onOutdated: () => void };

/** Who an old order is for, or why it opens nothing. An email that is the same decides nothing by itself. */
export function DecideOrder({ order: { id, version, sourceNumber, decision, choices }, onDecided, onOutdated }: DecideOrderProps) {
  const t = useTranslations("migration");
  const all = useTranslations();
  const { values, change, reset } = useFormDraft<Typed>(`decide ${id}`, empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();
  const label = t(decision ? "decideAgain" : "decide");
  const name = `${label}: ${sourceNumber}`;
  const kind = decisionKinds.find((one) => one === values.kind && choices.includes(one)) ?? null;

  const save = async () => {
    const reason = cleanWords(values.reason);
    const body = { version, decision: decisionOf({ ...values, kind: kind ?? "" }), reason };
    const missing: Record<string, string> = {};
    if (!kind) missing.kind = all("form.required");
    if (!reason) missing.reason = all("form.required");
    const checked = decideOrderRequestSchema.safeParse(body);
    const wrong = checked.success ? missing : { ...inForm(errorsOfInput(all, checked.error, body)), ...missing };
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    const result = await request.send({ method: "PUT", path: `/migration-orders/${encodeURIComponent(id)}/decision`, body, reply: migrationOrderSchema });
    if (!result) return;
    if (result.ok) {
      reset();
      return onDecided(result.data);
    }
    if (result.failure.code === "VALIDATION_FAILED") setErrors(inForm(errorsOfReply(all, result.failure.fields)));
    if (result.failure.code === "CONFLICT" || result.failure.code === "NOT_FOUND") onOutdated();
  };
  if (!values.isOpen) {
    return (
      <div>
        <Button variant="outline" aria-label={name} onPress={() => change({ isOpen: "yes" })}>
          {label}
        </Button>
      </div>
    );
  }
  return (
    <div role="group" aria-label={name} className={commerce.box}>
      <SaveForm request={request} errors={errors} saveLabel={t("saveDecision")} onSave={() => void save()} after={<Button onPress={reset}>{all("action.cancel")}</Button>}>
        <Select autoFocus name="kind" label={t("decision")} placeholder={all("shared.choose")} options={choices.map((one) => ({ id: one, label: t(`decisions.${one}`) }))} value={kind} onChange={(one) => change({ kind: String(one) })} {...(kind && { help: t(`decisionHelp.${kind}`) })} />
        {kind === "learner" && <LearnerSearch name="learnerId" searchLabel={t("findLearner")} searchHelp={t("findLearnerHelp")} label={t("learner")} value={values.learnerId} onChange={(learnerId) => change({ learnerId })} />}
        {kind === "invite" && <TextField name="email" type="email" autoComplete="off" label={t("email")} maxLength={254} value={values.email} onChange={(email) => change({ email })} />}
        {kind === "sameAs" && <TextField name="sourceNumber" autoComplete="off" label={t("sameAsNumber")} maxLength={50} value={values.sourceNumber} onChange={(number) => change({ sourceNumber: number })} />}
        <TextField name="reason" label={t("reason")} help={t("reasonHelp")} maxLength={500} value={values.reason} onChange={(reason) => change({ reason })} />
      </SaveForm>
    </div>
  );
}
