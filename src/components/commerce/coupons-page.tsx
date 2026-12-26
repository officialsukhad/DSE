"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { coursesResponseSchema } from "../../contracts/catalogue";
import {
  couponSchema,
  couponsResponseSchema,
  createCouponRequestSchema,
  maximumPercent,
  saveCouponRequestSchema,
  type Coupon,
} from "../../contracts/commerce-staff";
import { SaveForm } from "../account/save-form";
import { shownDay } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { fieldErrorsOf, fieldErrorWording } from "../identity/failure-wording";
import { mayHaveWorked, useRequest } from "../identity/use-request";
import { PickSeveral } from "../publishing/fields";
import { momentOf, momentText } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { useAll } from "../publishing/use-all";
import styles from "./commerce.module.css";
import { centsOf, dollarsOf, shownCents } from "./money";
import { PageFrame, Said, StateBadge } from "./parts";
import { StaffList } from "./staff-list";
import { useFormDraft } from "./use-form-draft";

const states = couponSchema.shape.state.options;

/** P27, only the coupons. */
export function CouponsPage() {
  const t = useTranslations("coupons");
  const all = useTranslations("staffOrders");
  const [open, setOpen] = useState<"new" | Coupon | null>(null);
  const [said, setSaid] = useState("");
  const [round, setRound] = useState(0);
  const show = (what: "new" | Coupon | null) => {
    setSaid("");
    setOpen(what);
  };
  const saved = () => {
    setOpen(null);
    setSaid(t("saved"));
    setRound((count) => count + 1);
  };
  return (
    <NeedsPermission anyOf={["coupon.manage"]}>
      <PageFrame title={t("title")} intro={t("intro")} isWide>
        <Said>{said}</Said>
        {open === null ? (
          <div>
            <Button variant="primary" onPress={() => show("new")}>
              {t("new")}
            </Button>
          </div>
        ) : (
          <CouponForm
            key={open === "new" ? "new" : open.id}
            coupon={open === "new" ? null : open}
            onSaved={saved}
            onClose={() => show(null)}
            onOutdated={() => setRound((count) => count + 1)}
          />
        )}
        <StaffList
          key={round}
          path="/coupons"
          reply={couponsResponseSchema}
          label={all("list")}
          empty={t("none")}
          choices={[{ key: "state", label: all("state"), options: states.map((id) => ({ id, label: t(`state.${id}`) })) }]}
        >
          {(coupon) => <CouponRow key={coupon.id} coupon={coupon} onEdit={() => show(coupon)} />}
        </StaffList>
      </PageFrame>
    </NeedsPermission>
  );
}

function CouponRow({ coupon, onEdit }: { coupon: Coupon; onEdit: () => void }) {
  const t = useTranslations("coupons");
  const locale = useLocale();
  const { code, name, discount, state, startsAt, endsAt, usedCount, maximumUses, courseIds } = coupon;
  return (
    <li className={styles.item}>
      <div className={styles.itemHead}>
        <span className={styles.name}>{code}</span>
        <span className={styles.amount}>
          {discount.kind === "percent"
            ? t("percentOff", { percent: discount.percent })
            : t("amountOff", { price: shownCents(locale, discount.amountCents) })}
        </span>
      </div>
      <p>{name}</p>
      <p className={styles.row}>
        <StateBadge look={state === "active" ? "good" : state === "scheduled" ? "wait" : undefined}>{t(`state.${state}`)}</StateBadge>
        <span className={styles.note}>
          {t("period", { from: shownDay(locale, startsAt), to: shownDay(locale, endsAt) })} ·{" "}
          {maximumUses === null ? t("used", { count: usedCount }) : t("usedOf", { count: usedCount, total: maximumUses })}
          {courseIds && ` · ${t("onlySome", { count: courseIds.length })}`}
        </span>
      </p>
      <div>
        <Button variant="outline" onPress={onEdit}>
          {t("edit", { code })}
        </Button>
      </div>
    </li>
  );
}

const formOf = (coupon: Coupon | null) => ({
  code: coupon?.code ?? "",
  name: coupon?.name ?? "",
  kind: coupon?.discount.kind ?? ("percent" as "percent" | "amount"),
  percent: coupon?.discount.kind === "percent" ? String(coupon.discount.percent) : "",
  amount: coupon?.discount.kind === "amount" ? dollarsOf(coupon.discount.amountCents) : "",
  startsAt: momentText(coupon?.startsAt ?? null),
  endsAt: momentText(coupon?.endsAt ?? null),
  maximumUses: coupon?.maximumUses?.toString() ?? "",
  maximumUsesEach: String(coupon?.maximumUsesEach ?? 1),
  courseIds: coupon?.courseIds ?? [],
  worksOnBundles: coupon?.worksOnBundles ?? false,
  isPaused: coupon?.isPaused ?? false,
});
type CouponValues = ReturnType<typeof formOf>;

/** `NaN` for what is no whole number, which the schema refuses. */
const wholeNumber = (text: string) => (/^\s*\d{1,9}\s*$/.test(text) ? Number(text) : NaN);

const inputOf = (form: CouponValues) => ({
  code: form.code,
  name: form.name,
  discount:
    form.kind === "percent"
      ? { kind: form.kind, percent: wholeNumber(form.percent) }
      : { kind: form.kind, amountCents: centsOf(form.amount) },
  startsAt: momentOf(form.startsAt),
  endsAt: momentOf(form.endsAt),
  maximumUses: form.maximumUses.trim() === "" ? null : wholeNumber(form.maximumUses),
  maximumUsesEach: wholeNumber(form.maximumUsesEach),
  courseIds: form.courseIds.length > 0 ? form.courseIds : null,
  worksOnBundles: form.worksOnBundles,
  isPaused: form.isPaused,
});

type CouponFormProps = { coupon: Coupon | null; onSaved: () => void; onClose: () => void; onOutdated: () => void };

function CouponForm({ coupon, onSaved, onClose, onOutdated }: CouponFormProps) {
  const t = useTranslations();
  const locale = useLocale();
  const request = useRequest();
  const draft = useFormDraft(`coupon/${coupon?.id ?? "new"}`, formOf(coupon));
  const form = draft.values;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const courses = useAll(withQuery("/courses", { locale }), coursesResponseSchema);

  const save = async () => {
    const input = inputOf(form);
    const parsed = coupon
      ? saveCouponRequestSchema.safeParse({ ...input, version: coupon.version })
      : createCouponRequestSchema.safeParse(input);
    if (!parsed.success) {
      const wrong = fieldErrorWording(t, fieldErrorsOf(parsed.error, input));
      const isWrong = (name: string) => wrong[name] !== undefined;
      return setErrors({
        ...wrong,
        ...(isWrong("code") && form.code.trim() && { code: t("coupons.codeHelp") }),
        ...(isWrong("discount") && {
          discount: form.kind === "percent" ? t("coupons.percentValue", { max: maximumPercent }) : t("coupons.amountValue"),
        }),
        ...(isWrong("endsAt") && input.endsAt && { endsAt: t("coupons.endsLater") }),
        ...(isWrong("maximumUses") && { maximumUses: t("coupons.wholeNumber", { min: 1, max: 100_000 }) }),
        ...(isWrong("maximumUsesEach") && { maximumUsesEach: t("coupons.wholeNumber", { min: 1, max: 100 }) }),
      });
    }
    setErrors({});
    const result = await request.send({
      method: coupon ? "PUT" : "POST",
      path: coupon ? `/coupons/${encodeURIComponent(coupon.id)}` : "/coupons",
      body: parsed.data,
      reply: couponSchema,
      ...(!coupon && { isKeyed: true }),
    });
    if (!result) return;
    if (result.ok) {
      draft.reset();
      return onSaved();
    }
    if (result.failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, result.failure.fields));
    else if (result.failure.code === "CONFLICT" || mayHaveWorked(result.failure)) onOutdated();
  };
  const title = coupon ? t("coupons.edit", { code: coupon.code }) : t("coupons.new");
  return (
    <section aria-label={title} className={styles.box}>
      <h2>{title}</h2>
      {request.failure?.code === "CONFLICT" && <p className={styles.problem}>{t("coupons.conflict")}</p>}
      <SaveForm
        request={request}
        errors={errors}
        onSave={() => void save()}
        saveLabel={t("coupons.save")}
        after={
          <div>
            <Button
              onPress={() => {
                draft.reset();
                onClose();
              }}
            >
              {t("action.cancel")}
            </Button>
          </div>
        }
      >
        <div className={styles.fields}>
          <TextField
            name="code"
            label={t("coupons.code")}
            help={t(coupon?.codeFixed ? "coupons.codeFixed" : "coupons.codeHelp")}
            isReadOnly={coupon?.codeFixed ?? false}
            autoFocus={!coupon?.codeFixed}
            autoComplete="off"
            spellCheck="false"
            maxLength={30}
            value={form.code}
            onChange={(code) => draft.change({ code })}
          />
          <TextField
            name="name"
            label={t("coupons.name")}
            help={t("coupons.nameHelp")}
            maxLength={100}
            value={form.name}
            onChange={(name) => draft.change({ name })}
          />
          <Select
            name="kind"
            label={t("coupons.kind")}
            placeholder={t("coupons.kind")}
            options={(["percent", "amount"] as const).map((id) => ({ id, label: t(`coupons.${id}`) }))}
            value={form.kind}
            onChange={(key) => {
              setErrors({});
              draft.change({ kind: key === "amount" ? "amount" : "percent" });
            }}
          />
          {form.kind === "percent" ? (
            <TextField
              key="percent"
              name="discount"
              label={t("coupons.percentValue", { max: maximumPercent })}
              inputMode="numeric"
              value={form.percent}
              onChange={(percent) => draft.change({ percent })}
            />
          ) : (
            <TextField
              key="amount"
              name="discount"
              label={t("coupons.amountValue")}
              inputMode="decimal"
              value={form.amount}
              onChange={(amount) => draft.change({ amount })}
            />
          )}
          <TextField
            name="startsAt"
            type="datetime-local"
            label={t("coupons.starts")}
            value={form.startsAt}
            onChange={(startsAt) => draft.change({ startsAt })}
          />
          <TextField
            name="endsAt"
            type="datetime-local"
            label={t("coupons.ends")}
            value={form.endsAt}
            onChange={(endsAt) => draft.change({ endsAt })}
          />
          <TextField
            name="maximumUses"
            label={t("coupons.maximum")}
            help={t("coupons.maximumHelp")}
            inputMode="numeric"
            value={form.maximumUses}
            onChange={(maximumUses) => draft.change({ maximumUses })}
          />
          <TextField
            name="maximumUsesEach"
            label={t("coupons.each")}
            inputMode="numeric"
            value={form.maximumUsesEach}
            onChange={(maximumUsesEach) => draft.change({ maximumUsesEach })}
          />
        </div>
        <PickSeveral
          name="courseIds"
          label={t("coupons.courses")}
          help={t("coupons.coursesHelp")}
          choices={courses.items?.map(({ id, title }) => ({ id, label: title })) ?? null}
          hasFailed={courses.hasFailed}
          value={form.courseIds}
          maximum={100}
          onChange={(courseIds) => draft.change({ courseIds })}
        />
        <Checkbox
          name="worksOnBundles"
          label={t("coupons.bundles")}
          isSelected={form.worksOnBundles}
          onChange={(worksOnBundles) => draft.change({ worksOnBundles })}
        />
        <Checkbox name="isPaused" label={t("coupons.paused")} isSelected={form.isPaused} onChange={(isPaused) => draft.change({ isPaused })} />
      </SaveForm>
    </section>
  );
}
