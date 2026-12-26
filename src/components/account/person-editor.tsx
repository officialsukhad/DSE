"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { detailsRequestSchema, detailsResponseSchema, type Account } from "../../contracts/account";
import { viewerResponseSchema } from "../../contracts/viewer";
import { CodeStep } from "../identity/code-step";
import { detailsDraft } from "../identity/drafts";
import { fieldErrorsOf, fieldErrorWording } from "../identity/failure-wording";
import { FocusStart } from "../identity/focus-start";
import { PersonFields } from "../identity/person-fields";
import { personRequest, phoneErrors } from "../identity/person-request";
import { splitPhone } from "../identity/phone";
import { setViewer } from "../identity/resource";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { Editor } from "./editor";
import { SaveForm } from "./save-form";

type PersonEditorProps = { account: Account; shownName: string; onChanged: () => Promise<void> };

/** Name, name order and phone. They are saved together, and a new phone then needs its own code. */
export function PersonEditor({ account, shownName, onChanged }: PersonEditorProps) {
  const t = useTranslations("account");
  return (
    <Editor
      id="person"
      title={t("person")}
      editLabel={t("changePerson")}
      onOpen={() =>
        detailsDraft.set({
          firstName: account.firstName,
          lastName: account.lastName ?? "",
          hasOneName: account.lastName === null,
          nameOrder: account.nameOrder,
          ...splitPhone(account.phone),
        })
      }
      onClosed={onChanged}
      view={
        <p>
          {shownName}
          <br />
          {account.phone}
        </p>
      }
    >
      {(close) => <PersonForm onSaved={() => close(t("saved"))} />}
    </Editor>
  );
}

function PersonForm({ onSaved }: { onSaved: () => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const draft = useStore(detailsDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [needsPhoneCode, setNeedsPhoneCode] = useState(false);
  const request = useRequest();

  const save = async () => {
    // The saved details were on the page, so what differs is what the person changed.
    const input = { ...personRequest(draft), confirmChanges: true };
    const parsed = detailsRequestSchema.safeParse(input);
    const wrong = parsed.success ? phoneErrors(input.phone) : fieldErrorsOf(parsed.error, input);
    if (!input.nameOrder) wrong.push({ path: "nameOrder", code: "REQUIRED" });
    if (!parsed.success || wrong.length > 0) return setErrors(fieldErrorWording(t, wrong));
    setErrors({});
    const result = await request.send({
      method: "PUT",
      path: "/account/details",
      body: parsed.data,
      reply: detailsResponseSchema,
    });
    if (!result) return;
    if (!result.ok) {
      if (result.failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, result.failure.fields));
    } else if (result.data.outcome === "saved") {
      setViewer(result.data.viewer);
      if (result.data.phoneCodeRequired) setNeedsPhoneCode(true);
      else onSaved();
    }
  };

  if (needsPhoneCode) {
    return (
      <FocusStart at="text">
        <p>{t("account.phoneCode")}</p>
        <CodeStep
          request={() => ({ path: "/account/phone-code", body: { language: locale } })}
          confirmPath="/account/phone-code/confirm"
          reply={viewerResponseSchema}
          onConfirmed={({ viewer }) => {
            setViewer(viewer);
            onSaved();
          }}
          lostHelp={<p>{t("account.mayBeSaved")}</p>}
        />
      </FocusStart>
    );
  }
  return (
    <SaveForm request={request} errors={errors} onSave={() => void save()}>
      <PersonFields
        value={draft}
        onChange={(part) => detailsDraft.set({ ...detailsDraft.get(), ...part })}
        asksNameOrder
      />
    </SaveForm>
  );
}
