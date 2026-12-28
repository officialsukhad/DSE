"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { coursesResponseSchema } from "../../contracts/catalogue";
import { addLicenceRequestSchema, groupStates, managedGroupActionRequestSchema, managedGroupsResponseSchema, type ManagedGroup } from "../../contracts/group-orders";
import { shownDay, shownList } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { CheckboxGroup } from "../controls/checkbox-group";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { SaveForm } from "../account/save-form";
import { hongKongToday, momentOf } from "../learning/time";
import { cleanWords } from "../learning/words";
import { useOffers } from "../offers/offers";
import { Action } from "../operations/action";
import { centsTyped, errorsOfInput, errorsOfReply, wholeNumber } from "../operations/errors";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { useAll } from "../publishing/use-all";
import { StateMessage } from "../states/state-message";
import { groupLooks } from "./own-giving";

/** Every group and school licence, for Finance and a Super admin. What a school pays is entered, and never worked out. */
export function ManagedGroupsPage() {
  return (
    <NeedsPermission anyOf={["subscription.manage"]}>
      <Groups />
    </NeedsPermission>
  );
}

function Groups() {
  const t = useTranslations("managedGroups");
  const { gifts, groups, schoolLicences, isKnown, failure, reload } = useOffers();
  const isOn = gifts || groups || schoolLicences;
  const [round, setRound] = useState(0);
  const [said, setSaid] = useState("");
  const done = (words: string) => {
    setSaid(words);
    setRound((count) => count + 1);
  };
  return (
    <PageFrame title={t("title")} intro={isOn && t("intro")} isWide isLoading={!isKnown && !failure} failure={isKnown ? null : failure} onRetry={() => void reload()}>
      {isKnown && !isOn && <StateMessage kind="unavailable" title={t("off")} message={t("offHelp")} />}
      {isOn && (
        <>
          <Said>{said}</Said>
          {schoolLicences && <NewLicence onDone={() => done(t("licenceAdded"))} />}
          <StaffList
            key={round}
            path="/managed-groups"
            reply={managedGroupsResponseSchema}
            label={t("title")}
            empty={t("none")}
            choices={[
              { key: "kind", label: t("kind"), options: (["group", "school"] as const).map((id) => ({ id, label: t(`kinds.${id}`) })) },
              { key: "state", label: t("state"), options: groupStates.map((id) => ({ id, label: t(`states.${id}`) })) },
            ]}
          >
            {(one) => <Managed key={one.group.id} managed={one} onDone={done} />}
          </StaffList>
        </>
      )}
    </PageFrame>
  );
}

function Managed({ managed: { group, contact, agreement, actions }, onDone }: { managed: ManagedGroup; onDone: (words: string) => void }) {
  const t = useTranslations("managedGroups");
  const locale = useLocale();
  const { id, version, kind, name, courses, places, used, state, startsOn, endsOn, totalCents } = group;
  const path: `/${string}` = `/managed-groups/${encodeURIComponent(id)}/actions`;
  const outdated = () => onDone(t("changedElsewhere"));
  return (
    <li className={commerce.item}>
      <div className={commerce.itemHead}>
        <span className={commerce.name}>{name}</span>
        <span className={commerce.amount}>{shownCents(locale, totalCents)}</span>
      </div>
      <p className={commerce.row}>
        <StateBadge look={groupLooks[state]}>{t(`states.${state}`)}</StateBadge>
        <span>{t(`kinds.${kind}`)}</span>
        <span className={commerce.note}>{t("used", { used, places })}</span>
      </p>
      <p>{shownList(locale, courses.map(({ title }) => shownIn(locale, title)))}</p>
      <p className={commerce.note}>
        {[t("contact", { name: contact.name ? `${contact.name}, ${contact.email}` : contact.email }), agreement && t("agreementOf", { number: agreement }), startsOn && endsOn && t("days", { from: shownDay(locale, momentOf(startsOn)), to: shownDay(locale, momentOf(endsOn)) })].filter(Boolean).join(" · ")}
      </p>
      <div className={commerce.row}>
        {actions.includes("confirmPayment") && (
          <Action
            id={`confirm ${id}`}
            label={t("confirmPayment")}
            named={name}
            intro={t("confirmHelp", { price: shownCents(locale, totalCents) })}
            fields={[
              { name: "paidOn", label: t("paidOn"), kind: "date" },
              { name: "bankReference", label: t("bankReference"), max: 100 },
            ]}
            start={{ paidOn: hongKongToday() }}
            isHeld
            schema={managedGroupActionRequestSchema}
            call={({ paidOn, bankReference }) => ({ path, body: { action: "confirmPayment", version, paidOn, bankReference } })}
            onDone={() => onDone(t("paymentConfirmed"))}
            onOutdated={outdated}
          />
        )}
        {actions.includes("end") && (
          <Action
            id={`end ${id}`}
            label={t("end")}
            named={name}
            intro={t(`endHelp.${kind}`)}
            fields={[{ name: "reason", label: t("reason"), help: t("reasonHelp"), max: 500 }]}
            isHeld
            schema={managedGroupActionRequestSchema}
            call={({ reason }) => ({ path, body: { action: "end", version, reason } })}
            onDone={() => onDone(t("ended"))}
            onOutdated={outdated}
          />
        )}
      </div>
    </li>
  );
}

const nothing = { isOpen: false, name: "", courseIds: [] as string[], cents: {} as Record<string, string>, places: "", startsOn: "", endsOn: "", agreement: "", contactEmail: "", reason: "" };

function NewLicence({ onDone }: { onDone: () => void }) {
  const t = useTranslations("managedGroups");
  const all = useTranslations();
  const locale = useLocale();
  const { values, change, reset } = useFormDraft("new licence", nothing);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();
  // Finance cannot read the list for staff, so this is what the site sells. A bundle is not offered, because each course has its own amount.
  const onSale = useAll(withQuery("/courses", { locale }), coursesResponseSchema);
  const courses = (onSale.items ?? []).filter(({ type }) => type !== "bundle").map(({ id, title }) => ({ id, label: title }));
  if (!values.isOpen) {
    return (
      <div>
        <Button variant="outline" onPress={() => change({ isOpen: true })}>
          {t("addLicence")}
        </Button>
      </div>
    );
  }
  const amounts = values.courseIds.map((courseId) => ({ courseId, cents: values.cents[courseId]?.trim() ? centsTyped(values.cents[courseId]) : undefined }));
  const isAdded = amounts.length > 0 && amounts.every(({ cents }) => typeof cents === "number");
  const save = async () => {
    const body = {
      name: cleanWords(values.name),
      courses: amounts,
      places: values.places.trim() ? wholeNumber(values.places) : undefined,
      startsOn: values.startsOn,
      endsOn: values.endsOn,
      agreement: cleanWords(values.agreement),
      contactEmail: values.contactEmail.trim(),
      reason: cleanWords(values.reason),
    };
    /** The amount of a course is at the place of that course. */
    const atFields = (found: Record<string, string>) => Object.fromEntries(Object.entries(found).map(([path, words]) => [path.replace(/^courses\.(\d+)\..+$/, (_, index: string) => `cents.${values.courseIds[Number(index)]}`), words]));
    const checked = addLicenceRequestSchema.safeParse(body);
    setErrors(checked.success ? {} : atFields(errorsOfInput(all, checked.error, body, t("daysMisfit"))));
    if (!checked.success) return;
    const result = await request.send({ method: "POST", path: "/managed-groups", body, isKeyed: true });
    if (result?.ok) {
      reset();
      onDone();
    } else if (result?.failure.code === "VALIDATION_FAILED") setErrors(atFields(errorsOfReply(all, result.failure.fields)));
  };
  const text = (name: "name" | "places" | "startsOn" | "endsOn" | "agreement" | "contactEmail" | "reason") => ({ name, label: t(name), value: values[name], onChange: (typed: string) => change({ [name]: typed }) });
  return (
    <Section title={t("addLicence")}>
      <p>{t("addLicenceHelp")}</p>
      {request.failure?.code === "ACTION_FORBIDDEN" && <p role="alert">{t("cannotLicence")}</p>}
      <SaveForm
        request={request}
        errors={errors}
        onSave={() => void save()}
        saveLabel={t("saveLicence")}
        after={
          <div>
            <Button onPress={reset}>{all("action.cancel")}</Button>
          </div>
        }
      >
        <TextField {...text("name")} help={t("nameHelp")} maxLength={100} />
        <CheckboxGroup name="courses" label={t("courses")} options={courses} value={values.courseIds} onChange={(courseIds) => change({ courseIds })} />
        {values.courseIds.map((id) => (
          <TextField key={id} name={`cents.${id}`} label={t("amountOf", { course: courses.find((one) => one.id === id)?.label ?? "" })} inputMode="decimal" maxLength={12} value={values.cents[id] ?? ""} onChange={(typed) => change({ cents: { ...values.cents, [id]: typed } })} />
        ))}
        {isAdded && <p role="status">{t("total", { price: shownCents(locale, amounts.reduce((sum, { cents }) => sum + (cents ?? 0), 0)) })}</p>}
        <TextField {...text("places")} inputMode="numeric" maxLength={3} />
        <TextField {...text("startsOn")} type="date" />
        <TextField {...text("endsOn")} type="date" />
        <TextField {...text("agreement")} help={t("agreementHelp")} maxLength={100} />
        <TextField {...text("contactEmail")} help={t("contactHelp")} type="email" autoComplete="off" maxLength={254} />
        <TextField {...text("reason")} help={t("reasonHelp")} maxLength={500} />
      </SaveForm>
    </Section>
  );
}
