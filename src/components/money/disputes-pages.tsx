"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { disputeEvidenceRequestSchema, disputeNoteRequestSchema, disputeSchema, disputesResponseSchema, disputeStates, type Dispute } from "../../contracts/finance";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { Facts } from "../library/video-usage-page";
import { Action } from "../operations/action";
import { NeedsPermission } from "../publishing/staff-frame";

const looks = { open: "wait", evidenceSent: "wait", won: "good", lost: undefined } as const;

/** P26d. Payments that a student's bank or wallet asked back. */
export function DisputesPage() {
  const t = useTranslations("disputes");
  const all = useTranslations();
  const locale = useLocale();
  return (
    <NeedsPermission anyOf={["dispute.manage"]}>
      <PageFrame title={t("title")} intro={t("intro")} isWide>
        <StaffList path="/disputes" reply={disputesResponseSchema} label={t("title")} empty={t("none")} choices={[{ key: "state", label: t("state"), options: disputeStates.map((id) => ({ id, label: t(`states.${id}`) })) }]}>
          {({ id, order, method, amountCents, state, openedAt, answerBy }) => (
            <li key={id} className={commerce.item}>
              <div className={commerce.itemHead}>
                <Link href={linkedPagePath(locale, "dispute", { disputeId: id })} className={commerce.name}>
                  {all("staffOrders.order", { number: order.number })}
                </Link>
                <span className={commerce.amount}>{shownCents(locale, amountCents)}</span>
              </div>
              <p className={commerce.row}>
                <StateBadge look={looks[state]}>{t(`states.${state}`)}</StateBadge>
                <span className={commerce.note}>{[all(`buying.method.${method}`), t("openedAt", { time: shownMoment(locale, openedAt) })].join(" · ")}</span>
              </p>
              {state === "open" && answerBy && <p>{t("answerBy", { time: shownMoment(locale, answerBy) })}</p>}
            </li>
          )}
        </StaffList>
      </PageFrame>
    </NeedsPermission>
  );
}

export function DisputePage({ disputeId }: { disputeId: string }) {
  return (
    <NeedsPermission anyOf={["dispute.manage"]}>
      <OneDispute key={disputeId} disputeId={disputeId} />
    </NeedsPermission>
  );
}

function useFactWords() {
  const t = useTranslations("disputes");
  const locale = useLocale();
  return ({ kind, value }: Dispute["facts"][number]) => {
    if (["orderedAt", "paidAt", "accessFrom"].includes(kind)) return Number.isNaN(Date.parse(value)) ? value : shownMoment(locale, value);
    if (kind === "refundedCents") return /^-?\d+$/.test(value) ? shownCents(locale, Number(value)) : value;
    return kind === "watchedPercent" ? t("percent", { value }) : value;
  };
}

function OneDispute({ disputeId }: { disputeId: string }) {
  const t = useTranslations("disputes");
  const all = useTranslations();
  const locale = useLocale();
  const factWords = useFactWords();
  const path = `/disputes/${encodeURIComponent(disputeId)}` as const;
  const { data, failure, reload } = useOwn(path, disputeSchema);
  const [said, setSaid] = useState("");
  const done = (words: string) => {
    setSaid(words);
    void reload();
  };
  const facts = data?.facts.map((fact) => [t(`facts.${fact.kind}`), factWords(fact)] as const) ?? [];
  return (
    <PageFrame
      title={data ? t("one", { number: data.order.number }) : t("title")}
      intro={
        data && (
          <p className={commerce.row}>
            <StateBadge look={looks[data.state]}>{t(`states.${data.state}`)}</StateBadge>
            <span className={commerce.amount}>{shownCents(locale, data.amountCents)}</span>
          </p>
        )
      }
      back={{ href: destinationPath(locale, "finance", "disputes"), label: t("title") }}
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {data && (
        <>
          <Said>{said}</Said>
          {data.state === "open" && data.answerBy && (
            <p className={`${commerce.box} ${commerce.warning}`}>
              <strong>{t("answerBy", { time: shownMoment(locale, data.answerBy) })}</strong>
            </p>
          )}
          <p>{t(`what.${data.state}`)}</p>
          <Section title={t("about")}>
            <Facts
              facts={[
                [t("method"), all(`buying.method.${data.method}`)],
                [t("opened"), shownMoment(locale, data.openedAt)],
                [t("reason"), data.reason ?? t("noReason")],
              ]}
            />
            <p>
              <Link href={linkedPagePath(locale, "financeOrder", { orderId: data.order.id })}>{t("openOrder")}</Link>
            </p>
          </Section>
          <Section title={t("known")}>{facts.length > 0 ? <Facts facts={facts} /> : <p>{t("noFacts")}</p>}</Section>
          {data.canSendEvidence && data.triedWords !== undefined && (
            <Section title={t("send")}>
              <p>{t("tried")}</p>
              <p className={commerce.words}>{data.triedWords}</p>
              <Action
                id={`evidence again ${disputeId}`}
                label={t("sendAgain")}
                variant="primary"
                isHeld
                schema={disputeEvidenceRequestSchema}
                call={() => ({ path: `${path}/evidence`, body: { version: data.version, words: data.triedWords } })}
                onOutdated={() => void reload()}
                onDone={() => done(t("sent"))}
              />
            </Section>
          )}
          {data.canSendEvidence && data.triedWords === undefined && (
            <Section title={t("send")}>
              <Action
                id={`evidence ${disputeId}`}
                label={t("send")}
                intro={t("sendHelp")}
                variant="primary"
                fields={[{ name: "words", label: t("words"), help: t("wordsHelp"), kind: "long", max: 4000 }]}
                isHeld
                schema={disputeEvidenceRequestSchema}
                call={({ words }) => ({ path: `${path}/evidence`, body: { version: data.version, words } })}
                onOutdated={() => void reload()}
                onDone={() => done(t("sent"))}
              />
            </Section>
          )}
          <Section title={t("notes")}>
            <p className={commerce.note}>{t("notesHelp")}</p>
            {data.notes.length === 0 ? (
              <p>{t("noNotes")}</p>
            ) : (
              <ul className={commerce.list} aria-label={t("notes")}>
                {data.notes.map(({ at, byName, text }, index) => (
                  <li key={`${at} ${index}`} className={commerce.item}>
                    <p className={commerce.note}>{t("noteBy", { name: byName, time: shownMoment(locale, at) })}</p>
                    <p className={commerce.words}>{text}</p>
                  </li>
                ))}
              </ul>
            )}
            <Action id={`dispute note ${disputeId}`} label={t("addNote")} fields={[{ name: "text", label: t("note"), kind: "long", max: 2000 }]} schema={disputeNoteRequestSchema} call={({ text }) => ({ path: `${path}/notes`, body: { text } })} onOutdated={() => void reload()} onDone={() => done(t("noteAdded"))} />
          </Section>
        </>
      )}
    </PageFrame>
  );
}
