"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CourseDetail } from "../../contracts/catalogue";
import { cartSchema } from "../../contracts/commerce";
import { destinationPath } from "../../contracts/routes";
import { shownDay } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { useSignInAddress, useStudent } from "../catalogue/use-student";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { callApi } from "../identity/api-client";
import { FormProblem } from "../identity/form-problem";
import { viewerResource } from "../identity/resource";
import { sessionHasEnded } from "../identity/session-return";
import { useRequest } from "../identity/use-request";
import { cartItemPath } from "./cart-page";
import styles from "./commerce.module.css";

type AddToCartProps = { course: CourseDetail; placesLeft: ReadonlyMap<string, number> };

/** Shown while the course can be bought. The cart and the checkout check everything again. */
export function AddToCart({ course, placesLeft }: AddToCartProps) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const student = useStudent();
  const signInAddress = useSignInAddress();
  const { send, isPending, failure, setFailure, waitSeconds } = useRequest();
  const batches = course.batches.filter(({ enrolment }) => enrolment === "open");
  const [picked, setPicked] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isAdded, setIsAdded] = useState(false);
  const [isLooking, setIsLooking] = useState(false);

  if (course.enrolment !== "open") return null;
  if (student.kind === "other") return <p className={styles.note}>{t("buying.studentsOnly")}</p>;
  if (student.kind === "signedOut") {
    return (
      <Button variant="primary" onPress={() => router.push(signInAddress())}>
        {t("buying.signInToBuy")}
      </Button>
    );
  }

  const batchId = batches.length === 1 ? batches[0]!.id : (batches.find(({ id }) => id === picked)?.id ?? null);

  /** Adding again replaces the classes, and those of a bundle are chosen in the cart. Null when the cart could not be read. */
  const chosenInCart = async () => {
    setFailure(null);
    setIsLooking(true);
    const cart = await callApi({ method: "GET", path: withQuery("/cart", { locale }), reply: cartSchema });
    if (!cart.ok && sessionHasEnded(cart.failure)) await viewerResource.load();
    setIsLooking(false);
    if (!cart.ok) {
      setFailure(cart.failure);
      return null;
    }
    const item = [...cart.data.items, ...cart.data.later].find(({ courseId }) => courseId === course.id);
    return (item?.parts ?? []).flatMap(({ courseId, chosenBatchId }) => (chosenBatchId ? [{ courseId, batchId: chosenBatchId }] : []));
  };

  const add = async () => {
    if (isLooking) return;
    if (batches.length > 0 && !batchId) return setErrors({ batch: t("buying.needBatch") });
    setErrors({});
    setIsAdded(false);
    const chosen = course.bundledCourses.length > 0 ? await chosenInCart() : batchId ? [{ courseId: course.id, batchId }] : [];
    if (!chosen) return;
    const result = await send({
      method: "PUT",
      path: withQuery(cartItemPath(course.id), { locale }),
      body: { list: "items", batches: chosen },
      reply: cartSchema,
    });
    setIsAdded(result?.ok ?? false);
  };
  const known = failure?.code === "ACTION_FORBIDDEN" ? "cartFull" : failure?.code === "NOT_FOUND" ? "courseGone" : null;
  return (
    <Form
      errors={errors}
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      {batches.length > 0 && (
        <Select
          name="batch"
          label={t("buying.batch")}
          placeholder={t("buying.chooseBatch")}
          options={batches.map(({ id, title, startsAt }) => ({
            id,
            label: placesLeft.has(id)
              ? t("buying.batchOption", { title, date: shownDay(locale, startsAt), count: placesLeft.get(id)! })
              : `${title} · ${shownDay(locale, startsAt)}`,
          }))}
          value={batchId}
          onChange={(key) => {
            setPicked(key === null ? null : String(key));
            setErrors({});
          }}
        />
      )}
      {course.bundledCourses.length > 0 && <p className={styles.note}>{t("buying.chooseInCart")}</p>}
      <Button type="submit" variant="primary" isBusy={isPending || isLooking} isDisabled={student.kind === "unknown" || waitSeconds > 0}>
        {t("buying.addToCart")}
      </Button>
      <div role="alert">{known && <p className={styles.problem}>{t(`buying.${known}`)}</p>}</div>
      <FormProblem failure={known ? null : failure} waitSeconds={waitSeconds} />
      <p role="status">
        {isAdded && (
          <>
            {t("buying.added")} <Link href={destinationPath(locale, "public", "cart")}>{t("buying.goToCart")}</Link>
          </>
        )}
      </p>
    </Form>
  );
}
