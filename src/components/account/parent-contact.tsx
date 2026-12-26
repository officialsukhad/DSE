"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type { z } from "zod";
import { parentContactRequestSchema, parentContactSchema } from "../../contracts/account";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import { ConfirmIdentity, needsConfirming } from "../identity/confirm-identity";
import { parentDraft } from "../identity/drafts";
import { fieldErrorsOf, fieldErrorWording } from "../identity/failure-wording";
import { FormProblem } from "../identity/form-problem";
import { PhoneFields } from "../identity/person-fields";
import { phoneErrors } from "../identity/person-request";
import { internationalPhone, splitPhone } from "../identity/phone";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { shownDate } from "./dates";
import { Editor } from "./editor";
import { SaveForm } from "./save-form";

/** The contract's safeguard: a new contact cannot be used at once by someone pretending to be a parent. */
const holdMilliseconds = 7 * 24 * 60 * 60 * 1000;

type ParentContactProps = { contact: z.infer<typeof parentContactSchema> | null; onChanged: () => Promise<void> };

/** One parent's name and phone, for support calls. It gives the parent no account and no access. */
export function ParentContact({ contact, onChanged }: ParentContactProps) {
  const t = useTranslations("account");
  const locale = useLocale();
  const usableFrom = contact ? Date.parse(contact.changedAt) + holdMilliseconds : 0;
  return (
    <Editor
      id="parent"
      title={t("parent")}
      intro={t("parentIntro")}
      editLabel={t(contact ? "changeParent" : "addParent")}
      onOpen={() => {
        if (contact) parentDraft.set({ name: contact.name, ...splitPhone(contact.phone) });
        else parentDraft.reset();
      }}
      onClosed={onChanged}
      view={
        contact ? (
          <>
            <p>
              {contact.name}
              <br />
              {contact.phone}
            </p>
            <p>{t("parentFrom", { date: shownDate(locale, usableFrom) })}</p>
          </>
        ) : (
          <p>{t("parentNone")}</p>
        )
      }
    >
      {(close) => (
        <>
          <p>{t("parentTell")}</p>
          <p>{t("parentSafety")}</p>
          <ParentForm onSaved={() => close(t("saved"))} />
          {contact && <RemoveParent onRemoved={() => close(t("removed"))} />}
        </>
      )}
    </Editor>
  );
}

function ParentForm({ onSaved }: { onSaved: () => void }) {
  const t = useTranslations();
  const draft = useStore(parentDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();
  const change = (part: Partial<typeof draft>) => parentDraft.set({ ...parentDraft.get(), ...part });

  const save = async () => {
    const input = { name: draft.name, phone: internationalPhone(draft.phoneRegion, draft.phoneNumber) };
    const parsed = parentContactRequestSchema.safeParse(input);
    const wrong = parsed.success ? phoneErrors(input.phone) : fieldErrorsOf(parsed.error, input);
    if (!parsed.success || wrong.length > 0) return setErrors(fieldErrorWording(t, wrong));
    setErrors({});
    const result = await request.send({
      method: "PUT",
      path: "/account/parent-contact",
      body: parsed.data,
      reply: parentContactSchema,
    });
    if (result?.ok) return onSaved();
    if (result?.failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, result.failure.fields));
  };

  return (
    <SaveForm request={request} errors={errors} onSave={() => void save()}>
      <TextField
        name="name"
        label={t("account.parentName")}
        autoComplete="off"
        isRequired
        value={draft.name}
        onChange={(name) => change({ name })}
      />
      <PhoneFields value={draft} onChange={change} autoComplete="off" />
    </SaveForm>
  );
}

function RemoveParent({ onRemoved }: { onRemoved: () => void }) {
  const t = useTranslations("account");
  const request = useRequest();
  const { failure, isPending, waitSeconds } = request;
  const remove = async () => {
    const result = await request.send({ method: "DELETE", path: "/account/parent-contact" });
    if (result?.ok) onRemoved();
  };
  if (needsConfirming(failure)) return <ConfirmIdentity request={request} onConfirmed={() => void remove()} />;
  return (
    <>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <div>
        <Button variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void remove()}>
          {t("removeParent")}
        </Button>
      </div>
    </>
  );
}
