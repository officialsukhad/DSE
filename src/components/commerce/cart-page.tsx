"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cartSchema, couponRequestSchema, type Cart, type CartItem } from "../../contracts/commerce";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownDay, shownList } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { useSignInAddress, useStudent } from "../catalogue/use-student";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useRequest, type WriteRequest } from "../identity/use-request";
import { StateMessage } from "../states/state-message";
import styles from "./commerce.module.css";
import { shownCents } from "./money";
import { PageFrame, Totals } from "./parts";
import { useFormDraft } from "./use-form-draft";

type Batches = { courseId: string; batchId: string }[];
type CartList = "items" | "later";

export const cartItemPath = (courseId: string): `/${string}` => `/cart/items/${encodeURIComponent(courseId)}`;

/** P07a. The cart belongs to a student's account, so everyone else is told what to do instead. */
export function CartPage() {
  const t = useTranslations();
  const router = useRouter();
  const student = useStudent();
  const signInAddress = useSignInAddress();
  if (student.kind === "student") return <OwnCart key={student.id} />;
  if (student.kind === "unknown") return <PageFrame title={t("cart.title")} isLoading />;
  const isStaff = student.kind === "other";
  return (
    <PageFrame title={t("cart.title")}>
      <StateMessage
        kind="unavailable"
        title={t(isStaff ? "buying.studentsOnly" : "cart.signedOutTitle")}
        {...(!isStaff && { message: t("cart.signedOut") })}
        actions={
          !isStaff && (
            <Button variant="primary" onPress={() => router.push(signInAddress())}>
              {t("action.signIn")}
            </Button>
          )
        }
      />
    </PageFrame>
  );
}

function OwnCart() {
  const t = useTranslations();
  const locale = useLocale();
  const { data: cart, failure, reload, set } = useOwn(withQuery("/cart", { locale }), cartSchema);
  const request = useRequest();

  /** Every change answers with the whole cart, so the page never works out a price. */
  const change = async (method: "PUT" | "DELETE", path: `/${string}`, body?: unknown) => {
    const result = await request.send({
      method,
      path: withQuery(path, { locale }),
      ...(body !== undefined && { body }),
      reply: cartSchema,
    });
    if (result?.ok) set(result.data);
    else if (result?.failure.code === "NOT_FOUND") void reload();
    return result;
  };
  const put = (courseId: string, list: CartList, batches: Batches) => void change("PUT", cartItemPath(courseId), { list, batches });

  return (
    <PageFrame title={t("cart.title")} isWide isLoading={!cart && !failure} failure={failure} onRetry={() => void reload()}>
      {cart && <CartContent cart={cart} request={request} put={put} change={change} />}
    </PageFrame>
  );
}

type CartContentProps = {
  cart: Cart;
  request: WriteRequest;
  put: (courseId: string, list: CartList, batches: Batches) => void;
  change: (method: "PUT" | "DELETE", path: `/${string}`, body?: unknown) => ReturnType<WriteRequest["send"]>;
};

function CartContent({ cart, request, put, change }: CartContentProps) {
  const t = useTranslations();
  const locale = useLocale();
  const { failure, isPending, waitSeconds } = request;
  const { items, later, hiddenCount, unpaidOrderId } = cart;
  const rows = (list: CartList) =>
    cart[list].map((item) => (
      <CartRow
        key={item.courseId}
        item={item}
        list={list}
        isPending={isPending}
        onPut={(to, batches) => put(item.courseId, to, batches)}
        onRemove={() => void change("DELETE", cartItemPath(item.courseId))}
      />
    ));
  return (
    <>
      <div role="alert">{failure?.code === "ACTION_FORBIDDEN" && <p className={styles.problem}>{t("cart.listFull")}</p>}</div>
      <FormProblem failure={failure?.code === "ACTION_FORBIDDEN" ? null : failure} waitSeconds={waitSeconds} />
      {unpaidOrderId && (
        <div className={`${styles.box} ${styles.warning}`}>
          <p>{t("cart.unpaid")}</p>
          <p>
            <Link href={linkedPagePath(locale, "checkoutOrder", { orderId: unpaidOrderId })}>{t("cart.openUnpaid")}</Link>
          </p>
        </div>
      )}
      {hiddenCount > 0 && <p className={styles.note}>{t("cart.hidden", { count: hiddenCount })}</p>}
      {items.length === 0 ? (
        <StateMessage
          kind="empty"
          title={t("cart.emptyTitle")}
          message={t("cart.empty")}
          actions={<Link href={destinationPath(locale, "public", "courses")}>{t("cart.findCourses")}</Link>}
        />
      ) : (
        <div className={styles.columns}>
          <section aria-label={t("cart.courses")} className={styles.stack}>
            <ul className={styles.list}>{rows("items")}</ul>
            <Repeated items={items} />
          </section>
          <Summary cart={cart} request={request} change={change} />
        </div>
      )}
      {later.length > 0 && (
        <section aria-labelledby="later" className={styles.section}>
          <h2 id="later">{t("cart.later")}</h2>
          <p className={styles.note}>{t("cart.laterIntro")}</p>
          <ul className={styles.list}>{rows("later")}</ul>
        </section>
      )}
    </>
  );
}

/** The same course alone and in a bundle can be bought. The student should at least know. */
function Repeated({ items }: { items: Cart["items"] }) {
  const t = useTranslations("cart");
  const parts = items.flatMap((item) => item.parts);
  const twice = parts.filter(({ courseId }, index) => parts.findIndex((part) => part.courseId === courseId) < index);
  const titles = new Map(twice.map(({ courseId, title }) => [courseId, title]));
  return [...titles].map(([courseId, title]) => (
    <p key={courseId} className={`${styles.box} ${styles.warning}`}>
      {t("twice", { title })}
    </p>
  ));
}

type CartRowProps = {
  item: CartItem;
  list: CartList;
  isPending: boolean;
  onPut: (list: CartList, batches: Batches) => void;
  onRemove: () => void;
};

/** The classes to send again. One that is no longer offered is left out, because the server refuses it. */
export const chosenBatches = (item: CartItem): Batches =>
  item.parts.flatMap(({ courseId, chosenBatchId, batches }) =>
    chosenBatchId && batches.some(({ id }) => id === chosenBatchId) ? [{ courseId, batchId: chosenBatchId }] : [],
  );

function CartRow({ item, list, isPending, onPut, onRemove }: CartRowProps) {
  const t = useTranslations();
  const locale = useLocale();
  const { title, parts, problems, separateCents } = item;
  const owned = parts.filter(({ isOwned }) => isOwned);
  const other = list === "items" ? "later" : "items";
  return (
    <li className={styles.item}>
      <div className={styles.itemHead}>
        <Link href={linkedPagePath(locale, "courseDetails", { courseSlug: item.slug })} className={styles.name}>
          {title}
        </Link>
        <span className={styles.amount}>{shownCents(locale, item.priceCents)}</span>
      </div>
      <p className={styles.note}>
        {t(`course.type.${item.type}`)} · {t("cart.access", { days: item.accessDays })}
        {separateCents !== null && separateCents > item.priceCents && ` · ${t("cart.separately", { price: shownCents(locale, separateCents) })}`}
      </p>
      {owned.length > 0 && !problems.includes("alreadyOwned") && (
        <p className={styles.note}>{t("cart.owned", { titles: shownList(locale, owned.map((part) => part.title)) })}</p>
      )}
      {parts
        .filter(({ batches }) => batches.length > 0)
        .map((part) => (
          <Select
            key={part.courseId}
            label={t("cart.batchFor", { title: part.title })}
            placeholder={t("buying.chooseBatch")}
            options={part.batches.map((batch) => ({
              id: batch.id,
              label: `${t("buying.batchOption", { title: batch.title, date: shownDay(locale, batch.startsAt), count: batch.placesLeft })} · ${batch.timetable}`,
            }))}
            isDisabled={isPending}
            disabledKeys={part.batches.filter(({ placesLeft }) => placesLeft === 0).map(({ id }) => id)}
            value={part.batches.some(({ id }) => id === part.chosenBatchId) ? part.chosenBatchId : null}
            onChange={(key) =>
              onPut(list, [
                ...chosenBatches(item).filter(({ courseId }) => courseId !== part.courseId),
                { courseId: part.courseId, batchId: String(key) },
              ])
            }
          />
        ))}
      {problems.map((problem) => (
        <p key={problem} className={styles.problem}>
          {t(`cart.problem.${problem}`)}
        </p>
      ))}
      <div className={styles.row}>
        <Button
          variant="outline"
          isBusy={isPending}
          aria-label={t(other === "later" ? "cart.saveForLaterNamed" : "cart.moveToCartNamed", { title })}
          onPress={() => onPut(other, chosenBatches(item))}
        >
          {t(other === "later" ? "cart.saveForLater" : "cart.moveToCart")}
        </Button>
        <Button isBusy={isPending} aria-label={t("cart.removeNamed", { title })} onPress={onRemove}>
          {t("action.remove")}
        </Button>
      </div>
    </li>
  );
}

function Summary({ cart, request, change }: Pick<CartContentProps, "cart" | "request" | "change">) {
  const t = useTranslations();
  const locale = useLocale();
  const { quote, checkout, items } = cart;
  const canGoOn = quote !== null && checkout.isOpen;
  return (
    <section aria-labelledby="total" className={`${styles.box} ${styles.summary}`}>
      <h2 id="total">{t("cart.summary")}</h2>
      <Coupon cart={cart} request={request} change={change} />
      <Totals {...cart} />
      {canGoOn ? (
        <p>
          <Link href={linkedPagePath(locale, "checkout")} className={styles.action}>
            {t("cart.checkout")}
          </Link>
        </p>
      ) : (
        <p className={styles.note}>
          {!checkout.isOpen ? t("cart.closed") : items.some(({ problems }) => problems.length > 0) ? t("cart.solveFirst") : t("checkout.nothing")}
        </p>
      )}
    </section>
  );
}

function Coupon({ cart: { coupon }, request, change }: Pick<CartContentProps, "cart" | "request" | "change">) {
  const t = useTranslations("cart");
  const draft = useFormDraft("coupon", { code: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const use = async () => {
    const parsed = couponRequestSchema.safeParse(draft.values);
    if (!parsed.success) return setErrors({ code: t("couponFormat") });
    setErrors({});
    const result = await change("PUT", "/cart/coupon", parsed.data);
    if (result?.ok) draft.reset();
  };
  return (
    <>
      <div role="status">
        {coupon && (
          <p className={coupon.problem ? styles.problem : undefined}>
            {coupon.problem ? t(`couponProblem.${coupon.problem}`, { code: coupon.code }) : t("couponUsed", { code: coupon.code })}
          </p>
        )}
      </div>
      {coupon ? (
        <div>
          <Button variant="outline" isBusy={request.isPending} onPress={() => void change("DELETE", "/cart/coupon")}>
            {t("removeCoupon", { code: coupon.code })}
          </Button>
        </div>
      ) : (
        <Form
          errors={errors}
          onSubmit={(event) => {
            event.preventDefault();
            void use();
          }}
        >
          <TextField
            name="code"
            label={t("coupon")}
            autoComplete="off"
            spellCheck="false"
            value={draft.values.code}
            onChange={(code) => draft.change({ code })}
          />
          <div>
            <Button type="submit" variant="outline" isBusy={request.isPending} isDisabled={request.waitSeconds > 0}>
              {t("useCoupon")}
            </Button>
          </div>
        </Form>
      )}
    </>
  );
}
