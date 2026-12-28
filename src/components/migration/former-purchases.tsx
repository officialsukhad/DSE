"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { answerFormerPurchaseRequestSchema, formerPurchaseSchema, formerPurchasesResponseSchema, type FormerPurchase } from "../../contracts/migration";
import { destinationPath } from "../../contracts/routes";
import { useOwnPages } from "../account/use-own-pages";
import { shownLastDay, shownList } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { Confirm, Said, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { shownIn } from "../publishing/form-values";
import { StillArriving } from "../states/in-order";

/** What the former shop sold and nobody has accepted yet. It says nothing at all to the many who have nothing there. */
export function FormerPurchases({ onAccepted }: { onAccepted: () => void }) {
  const t = useTranslations("formerPurchases");
  const all = useTranslations("action");
  const locale = useLocale();
  const { items, isLoaded, failure, reload, hasMore, showMore } = useOwnPages("/former-purchases", formerPurchasesResponseSchema);
  const [said, setSaid] = useState("");
  const open = items.filter(({ state }) => state === "waiting" || state === "expired");
  if (failure?.code === "NOT_FOUND" || failure?.code === "FEATURE_UNAVAILABLE") return null;
  if (!isLoaded) {
    return failure ? (
      <p className={commerce.row}>
        <span role="alert">{t("failed")}</span>
        <Button variant="outline" onPress={() => void reload()}>
          {all("tryAgain")}
        </Button>
      </p>
    ) : (
      <StillArriving />
    );
  }
  const answered = (purchase: FormerPurchase) => {
    void reload();
    if (purchase.state !== "accepted") return setSaid(t("declined"));
    setSaid(t("accepted", { names: shownList(locale, purchase.courses.map(({ title }) => shownIn(locale, title))) }));
    onAccepted();
  };
  return (
    <>
      <Said>{said}</Said>
      {open.length > 0 && (
        <Section title={t("title")}>
          <p>{t("intro")}</p>
          <ul aria-label={t("title")} className={commerce.list}>
            {open.map((purchase) => (
              <Purchase key={purchase.id} purchase={purchase} onAnswered={answered} reload={() => void reload()} />
            ))}
          </ul>
          {hasMore && (
            <div>
              <Button variant="outline" onPress={() => void showMore()}>
                {t("more")}
              </Button>
            </div>
          )}
        </Section>
      )}
    </>
  );
}

type PurchaseProps = { purchase: FormerPurchase; onAnswered: (next: FormerPurchase) => void; reload: () => void };

function Purchase({ purchase: { id, version, state, courses, answerBy }, onAnswered, reload }: PurchaseProps) {
  const t = useTranslations("formerPurchases");
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const names = shownList(locale, courses.map(({ title }) => shownIn(locale, title)));
  const answer = async (one: "accept" | "decline") => {
    const body = answerFormerPurchaseRequestSchema.parse({ version, answer: one });
    const result = await send({ method: "POST", path: `/former-purchases/${encodeURIComponent(id)}/answer`, body, reply: formerPurchaseSchema, isKeyed: true });
    if (result?.ok) onAnswered(result.data);
    else if (result && ["CONFLICT", "NOT_FOUND"].includes(result.failure.code)) reload();
  };
  return (
    <li className={commerce.item}>
      {courses.map(({ id: courseId, title, access }) => (
        <div key={courseId}>
          <p className={commerce.name}>{shownIn(locale, title)}</p>
          <p>{access.kind === "until" ? t("until", { day: shownLastDay(locale, access.endsAt) }) : t("days", { count: access.days })}</p>
        </div>
      ))}
      {state === "expired" ? (
        <p>
          {t("expired")} <Link href={destinationPath(locale, "student", "helpCentre")}>{t("write")}</Link>
        </p>
      ) : (
        <>
          {answerBy && <p className={commerce.note}>{t("answerBy", { day: shownLastDay(locale, answerBy) })}</p>}
          <FormProblem failure={failure} waitSeconds={waitSeconds} />
          <div className={commerce.row}>
            <Button variant="primary" aria-label={`${t("accept")}: ${names}`} isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void answer("accept")}>
              {t("accept")}
            </Button>
            <Confirm label={t("decline")} named={names} question={t("declineQuestion")} yes={t("declineYes")} no={t("goBack")} isBusy={isPending} onYes={() => void answer("decline")} />
          </div>
        </>
      )}
    </li>
  );
}
