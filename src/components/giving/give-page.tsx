"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { paymentPageSchema } from "../../contracts/commerce";
import { addGiftRequestSchema, addGroupRequestSchema, maximumPlaces, placeQuoteRequestSchema, placeQuoteSchema, purchaseKinds, type PlaceQuote } from "../../contracts/group-orders";
import { destinationPath } from "../../contracts/routes";
import { shownDay } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { PageFrame, Section } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { usePaymentPage } from "../commerce/use-payment-page";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { momentOf } from "../learning/time";
import { cleanWords } from "../learning/words";
import { useOffers } from "../offers/offers";
import { errorsOfInput, errorsOfReply, wholeNumber } from "../operations/errors";
import { shownIn } from "../publishing/form-values";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";

type Kind = (typeof purchaseKinds)[number];

/** One course for someone else. The price comes from the server before anyone agrees, and no total is ever sent back. */
export function GivePage({ courseId }: { courseId: string }) {
  const t = useTranslations("giving");
  const orders = useTranslations("orders");
  const locale = useLocale();
  const { gifts, groups, isKnown, failure, reload } = useOffers();
  if (!useWorkspaceViewer()) return null;
  const kinds = purchaseKinds.filter((kind) => (kind === "gift" ? gifts : groups));
  return (
    <PageFrame title={t("title")} intro={kinds.length > 0 && t("intro")} back={{ href: destinationPath(locale, "student", "purchases"), label: orders("title") }} isLoading={!isKnown && !failure} failure={isKnown ? null : failure} onRetry={() => void reload()}>
      {isKnown && (kinds.length > 0 ? <Choose courseId={courseId} kinds={kinds} /> : <StateMessage kind="unavailable" title={t("off")} />)}
    </PageFrame>
  );
}

function Choose({ courseId, kinds }: { courseId: string; kinds: readonly Kind[] }) {
  const t = useTranslations("giving");
  const all = useTranslations();
  const { values, change } = useFormDraft(`give ${courseId}`, { kind: kinds[0]! as Kind, places: "" });
  const kind = kinds.includes(values.kind) ? values.kind : kinds[0]!;
  const [quote, setQuote] = useState<PlaceQuote | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [hasChanged, setHasChanged] = useState(false);
  const { send, failure, isPending, waitSeconds } = useRequest();
  const ask = async () => {
    const body = kind === "gift" ? { kind, courseId } : { kind, courseId, places: values.places.trim() ? wholeNumber(values.places) : undefined };
    const checked = placeQuoteRequestSchema.safeParse(body);
    setErrors(checked.success ? {} : errorsOfInput(all, checked.error, body));
    if (!checked.success) return;
    const result = await send({ method: "POST", path: "/place-quotes", body, reply: placeQuoteSchema, isKeyed: true });
    if (result?.ok) setQuote(result.data);
    else if (result?.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields));
  };
  const again = (part: Partial<typeof values>) => {
    change(part);
    setQuote(null);
    setHasChanged(false);
  };
  const cannot = failure?.code === "ACTION_FORBIDDEN" || failure?.code === "NOT_FOUND";
  return (
    <>
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          setHasChanged(false);
          void ask();
        }}
      >
        {kinds.length > 1 && <Select name="kind" label={t("forWhom")} placeholder={t("forWhom")} options={kinds.map((id) => ({ id, label: t(`kinds.${id}`) }))} value={kind} onChange={(id) => again({ kind: kinds.find((one) => one === id) ?? kind })} />}
        <p>{t(`kindHelp.${kind}`)}</p>
        {kind === "group" && <TextField name="places" label={t("places")} help={t("placesHelp", { maximum: maximumPlaces })} inputMode="numeric" maxLength={3} value={values.places} onChange={(places) => again({ places })} />}
        {cannot ? <p role="alert">{t("notThisCourse")}</p> : <FormProblem failure={failure} waitSeconds={waitSeconds} />}
        {!quote && (
          <div>
            <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
              {t("seePrice")}
            </Button>
          </div>
        )}
      </Form>
      {hasChanged && <p role="alert">{t("changed")}</p>}
      {quote && (
        <Buy
          key={quote.quote}
          kind={kind}
          quote={quote}
          onChanged={() => {
            setQuote(null);
            setHasChanged(true);
            void ask();
          }}
        />
      )}
    </>
  );
}

function Buy({ kind, quote, onChanged }: { kind: Kind; quote: PlaceQuote; onChanged: () => void }) {
  const t = useTranslations("giving");
  const all = useTranslations();
  const locale = useLocale();
  const { course, places, eachCents, totalCents, accessDays, acceptBy, terms } = quote;
  const { values, change } = useFormDraft(`give ${kind} ${course.id}`, { email: "", message: "", name: "" });
  // Agreed again after every change of the price or the terms.
  const [agrees, setAgrees] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { send, failure, isPending, waitSeconds } = useRequest();
  const { isLeaving, open } = usePaymentPage(onChanged);
  const price = shownCents(locale, totalCents);
  const pay = async () => {
    if (isLeaving) return;
    const shared = { quote: quote.quote, courseId: course.id, agreesToTerms: agrees };
    const body = kind === "gift" ? { ...shared, email: values.email.trim(), message: cleanWords(values.message) || null } : { ...shared, places, name: cleanWords(values.name) };
    const checked = (kind === "gift" ? addGiftRequestSchema : addGroupRequestSchema).safeParse(body);
    const wrong = checked.success ? {} : errorsOfInput(all, checked.error, body);
    if (!agrees) wrong.agreesToTerms = t("agreeFirst");
    setErrors(wrong);
    if (!checked.success) return;
    const result = await send({ method: "POST", path: kind === "gift" ? "/gifts" : "/course-groups", body, reply: paymentPageSchema, isKeyed: true });
    if (result?.ok) open(result.data.url);
    else if (result?.failure.code === "CONFLICT") onChanged();
    // The address itself was checked above, so what is left is their own.
    else if (result?.failure.code === "VALIDATION_FAILED") setErrors({ ...errorsOfReply(all, result.failure.fields), ...(result.failure.fields?.some(({ path }) => path === "email") && { email: t("ownEmail") }) });
  };
  return (
    <Section title={shownIn(locale, course.title)}>
      <p>
        <strong>{price}</strong>
        {places > 1 && ` · ${t("each", { count: places, price: shownCents(locale, eachCents) })}`}
      </p>
      <p>{t("access", { count: accessDays })}</p>
      <p>{t("acceptBy", { day: shownDay(locale, momentOf(acceptBy)) })}</p>
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          void pay();
        }}
      >
        {kind === "gift" ? (
          <>
            <TextField name="email" type="email" label={t("email")} help={t("emailHelp")} autoComplete="off" maxLength={254} value={values.email} onChange={(email) => change({ email })} />
            <TextField name="message" label={t("message")} optional={all("form.optional")} help={t("messageHelp")} rows={3} maxLength={500} value={values.message} onChange={(message) => change({ message })} />
          </>
        ) : (
          <TextField name="name" label={t("groupName")} help={t("groupNameHelp")} maxLength={100} value={values.name} onChange={(name) => change({ name })} />
        )}
        <h3>{t("terms")}</h3>
        <p className={commerce.words}>{terms}</p>
        <Checkbox label={t("agree")} isSelected={agrees} onChange={setAgrees} />
        {errors.agreesToTerms && !agrees && <p role="alert">{errors.agreesToTerms}</p>}
        <FormProblem failure={failure?.code === "VALIDATION_FAILED" && Object.keys(errors).length > 0 ? null : failure} waitSeconds={waitSeconds} />
        <div>
          <Button type="submit" variant="primary" isBusy={isPending || isLeaving} isDisabled={waitSeconds > 0}>
            {t("pay", { price })}
          </Button>
        </div>
      </Form>
    </Section>
  );
}
