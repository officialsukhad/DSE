"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { coursesResponseSchema } from "../../contracts/catalogue";
import {
  createPlanRequestSchema,
  managedSubscriptionsResponseSchema,
  savePlanOfferRequestSchema,
  subscriptionPlanSchema,
  subscriptionPlansResponseSchema,
  type SubscriptionPlan,
} from "../../contracts/finance";
import { linkedPagePath } from "../../contracts/routes";
import Link from "next/link";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { centsOf, dollarsOf, shownCents } from "../commerce/money";
import { ListOfPages, OwnList, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { Tabs } from "../controls/tabs";
import { TextField } from "../controls/text-field";
import { ConfirmIdentity, needsConfirming } from "../identity/confirm-identity";
import { useRequest } from "../identity/use-request";
import { KeptForm } from "../learning/kept-form";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { BothField, PickSeveral } from "../publishing/fields";
import { shownIn } from "../publishing/form-values";
import { focusField } from "../publishing/problem-list";
import { NeedsPermission } from "../publishing/staff-frame";
import { useAll } from "../publishing/use-all";
import { useDraft } from "../publishing/use-draft";
import { StateMessage } from "../states/state-message";
import { useOffers } from "./offers";
import { subscriptionLooks } from "./own-offers";

/** P07d. Plans and who has them. While subscriptions are off, the page only says so. */
export function SubscriptionsPage() {
  const t = useTranslations("subscriptions");
  const { subscriptions: isOn, isKnown, failure, reload } = useOffers();
  return (
    <NeedsPermission anyOf={["subscription.manage"]}>
      <PageFrame title={t("title")} intro={isOn && t("intro")} isWide isLoading={!isKnown && !failure} failure={isKnown ? null : failure} onRetry={() => void reload()}>
        {!isKnown ? null : isOn ? (
          <Tabs
            label={t("title")}
            items={[
              { id: "plans", label: t("plans"), content: <Plans /> },
              { id: "people", label: t("people"), content: <People /> },
            ]}
          />
        ) : (
          <StateMessage kind="unavailable" title={t("off")} message={t("offHelp")} />
        )}
      </PageFrame>
    </NeedsPermission>
  );
}

function Plans() {
  const t = useTranslations("subscriptions");
  const locale = useLocale();
  const pages = useOwnPages<SubscriptionPlan>("/managed-plans", subscriptionPlansResponseSchema);
  const [said, setSaid] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const saved = (plan: SubscriptionPlan) => {
    setOpen(null);
    setSaid(t("saved", { name: shownIn(locale, plan.title) }));
    void pages.reload();
  };
  const form = (plan: SubscriptionPlan | null) => <PlanForm plan={plan} onSaved={saved} onOutdated={() => void pages.reload()} onClose={() => setOpen(null)} />;
  return (
    <Section title={t("plans")}>
      <Said>{said}</Said>
      {open === "new" ? (
        form(null)
      ) : (
        <div>
          <Button variant="primary" onPress={() => setOpen("new")}>
            {t("newPlan")}
          </Button>
        </div>
      )}
      <ListOfPages pages={pages} label={t("plans")} empty={t("noPlans")}>
        {(plan) => (
          <li key={plan.id} className={commerce.item}>
            <div className={commerce.itemHead}>
              <strong className={commerce.name}>{shownIn(locale, plan.title)}</strong>
              <span className={commerce.amount}>{t(`price.${plan.every}`, { price: shownCents(locale, plan.priceCents) })}</span>
            </div>
            <p className={commerce.row}>
              <StateBadge look={plan.isOpen ? "good" : undefined}>{t(plan.isOpen ? "isOpen" : "isClosed")}</StateBadge>
              <span className={commerce.note}>{t("courseCount", { count: plan.courseIds.length })}</span>
            </p>
            {open === plan.id ? (
              form(plan)
            ) : (
              <div>
                <Button variant="outline" aria-label={`${t("change")}: ${shownIn(locale, plan.title)}`} onPress={() => setOpen(plan.id)}>
                  {t("change")}
                </Button>
              </div>
            )}
          </li>
        )}
      </ListOfPages>
    </Section>
  );
}

const both = { en: "", "zh-HK": "" };
const formOf = (plan: SubscriptionPlan | null) => ({
  title: plan?.title ?? both,
  description: plan?.description ?? both,
  price: plan ? dollarsOf(plan.priceCents) : "",
  every: plan?.every ?? ("month" as SubscriptionPlan["every"]),
  courseIds: plan?.courseIds ?? [],
  isOpen: plan?.isOpen ?? false,
});

type PlanFormProps = { plan: SubscriptionPlan | null; onSaved: (plan: SubscriptionPlan) => void; onOutdated: () => void; onClose: () => void };

function PlanForm({ plan, onSaved, onOutdated, onClose }: PlanFormProps) {
  const t = useTranslations("subscriptions");
  const all = useTranslations();
  const locale = useLocale();
  const courses = useAll(withQuery("/courses", { locale }), coursesResponseSchema);
  const work = useDraft(`plan ${plan?.id ?? "new"}`, plan?.version ?? 0, formOf(plan));
  const { form, change } = work;
  const request = useRequest();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const { price, isOpen, ...rest } = form;
    const body = { ...rest, priceCents: centsOf(price), ...(plan && { version: plan.version, isOpen }) };
    const checked = (plan ? savePlanOfferRequestSchema : createPlanRequestSchema).safeParse(body);
    const wrong = checked.success ? {} : errorsOfInput(all, checked.error, body);
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return focusField(Object.keys(wrong)[0]!);
    const result = await request.send({ method: plan ? "PUT" : "POST", path: plan ? `/managed-plans/${encodeURIComponent(plan.id)}` : "/managed-plans", body, reply: subscriptionPlanSchema, isKeyed: !plan });
    if (!result) return;
    if (result.ok) {
      work.drop();
      return onSaved(result.data);
    }
    if (result.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields));
    if (result.failure.code === "CONFLICT") onOutdated();
  };
  if (needsConfirming(request.failure)) return <ConfirmIdentity request={request} onConfirmed={() => void save()} />;
  return (
    <KeptForm
      work={work}
      request={{ ...request, isGone: false, save }}
      errors={errors}
      label={t("save")}
      onSave={() => void save()}
      onClose={onClose}
      other={plan && <p>{[shownIn(locale, plan.title), t(`price.${plan.every}`, { price: shownCents(locale, plan.priceCents) }), t(plan.isOpen ? "isOpen" : "isClosed")].join(" · ")}</p>}
    >
      <BothField name="title" label={t("name")} value={form.title} onChange={(title) => change({ title })} />
      <BothField name="description" label={t("description")} rows={3} value={form.description} onChange={(description) => change({ description })} />
      <div className={commerce.fields}>
        <TextField name="priceCents" label={t("priceTyped")} help={plan ? t("priceHelp") : undefined} inputMode="decimal" value={form.price} onChange={(price) => change({ price })} />
        <Select name="every" label={t("every")} placeholder={t("every")} options={(["month", "year"] as const).map((id) => ({ id, label: t(`everyOne.${id}`) }))} value={form.every} onChange={(every) => change({ every: every as SubscriptionPlan["every"] })} />
      </div>
      <PickSeveral name="courseIds" label={t("planCourses")} choices={courses.items?.map(({ id, title }) => ({ id, label: title })) ?? null} hasFailed={courses.hasFailed} maximum={50} value={form.courseIds} onChange={(courseIds) => change({ courseIds })} />
      {plan && <Checkbox name="isOpen" label={t("offer")} help={t("offerHelp")} isSelected={form.isOpen} onChange={(isOpen) => change({ isOpen })} />}
    </KeptForm>
  );
}

function People() {
  const t = useTranslations("subscriptions");
  const locale = useLocale();
  return (
    <Section title={t("people")}>
      <p className={commerce.note}>{t("peopleHelp")}</p>
      <OwnList path="/managed-subscriptions" reply={managedSubscriptionsResponseSchema} label={t("people")} empty={t("nobody")}>
        {({ id, learner, plan, priceCents, every, state, paidUntil, renewsAt }) => (
          <li key={id} className={commerce.item}>
            <div className={commerce.itemHead}>
              <Link href={linkedPagePath(locale, "adminLearner", { learnerId: learner.id })} className={commerce.name}>
                {learner.name ?? learner.email}
              </Link>
              <span className={commerce.amount}>{t(`price.${every}`, { price: shownCents(locale, priceCents) })}</span>
            </div>
            <p className={commerce.row}>
              <StateBadge look={subscriptionLooks[state]}>{t(`states.${state}`)}</StateBadge>
              {shownIn(locale, plan.title)}
            </p>
            <p className={commerce.note}>{[paidUntil && t("paidUntil", { day: shownDay(locale, paidUntil) }), renewsAt && t("renewsAt", { day: shownDay(locale, renewsAt) })].filter(Boolean).join(" · ")}</p>
          </li>
        )}
      </OwnList>
    </Section>
  );
}
