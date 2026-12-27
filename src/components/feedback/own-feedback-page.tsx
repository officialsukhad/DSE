"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { feedbackResponseSchema } from "../../contracts/requests";
import { linkedPagePath } from "../../contracts/routes";
import { OwnPage } from "../account/own-page";
import { useOwnPages } from "../account/use-own-pages";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { SendFeedback } from "./send-feedback";

/** What this person told us, and the answers. */
export function OwnFeedbackPage() {
  const t = useTranslations("feedback");
  return <OwnPage title={t("title")}>{() => <OwnFeedback />}</OwnPage>;
}

export const feedbackLooks = { open: "wait", done: "good", declined: undefined } as const;

function OwnFeedback() {
  const t = useTranslations("feedback");
  const all = useTranslations();
  const locale = useLocale();
  const pages = useOwnPages("/feedback", feedbackResponseSchema);
  const [said, setSaid] = useState("");
  const sent = () => {
    setSaid(t("sent"));
    void pages.reload();
  };
  return (
    <PageFrame title={t("title")} intro={t("pageIntro")} back={{ href: linkedPagePath(locale, "account"), label: all("account.title") }}>
      <Said>{said}</Said>
      <Section title={t("tell")}>
        <SendFeedback kind="suggestion" about={{ kind: "none" }} onSent={sent} />
        <SendFeedback kind="problem" about={{ kind: "none" }} onSent={sent} />
        <p className={commerce.note}>{t("needsAnswer")}</p>
      </Section>
      <Section title={t("mine")}>
        <ListOfPages pages={pages} label={t("mine")} empty={t("none")}>
          {({ id, kind, at, message, stars, state, answer }) => (
            <li key={id} className={commerce.item}>
              <p className={commerce.row}>
                <strong>{t(`kinds.${kind}`)}</strong>
                <StateBadge look={feedbackLooks[state]}>{t(`states.${state}`)}</StateBadge>
              </p>
              <p className={commerce.note}>{shownMoment(locale, at)}</p>
              {stars && <p>{t("starCount", { count: stars })}</p>}
              {message && <p className={commerce.words}>{message}</p>}
              {answer && (
                <div className={commerce.box}>
                  <strong>{t("answer")}</strong>
                  <p className={commerce.words}>{answer}</p>
                </div>
              )}
            </li>
          )}
        </ListOfPages>
      </Section>
    </PageFrame>
  );
}
