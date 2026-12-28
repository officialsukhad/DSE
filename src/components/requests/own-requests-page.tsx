"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { z } from "zod";
import { dataGroups, dataRequestSchema, dataRequestsResponseSchema, openDataRequestSchema, type DataRequest } from "../../contracts/requests";
import { linkedPagePath } from "../../contracts/routes";
import { OwnPage } from "../account/own-page";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay, shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { saveFile } from "../learning/save-file";
import { momentOf } from "../learning/time";
import { Action, type ActionField } from "../operations/action";
import { usePublishedPages } from "../site/published-pages";

/** One's own requests about personal data: a copy, a correction, a deletion. */
export function OwnRequestsPage() {
  const t = useTranslations("dataRequests");
  return <OwnPage title={t("title")}>{() => <Requests />}</OwnPage>;
}

const isOpen = ({ state }: DataRequest) => state === "open" || state === "inWork";

function Requests() {
  const t = useTranslations("dataRequests");
  const all = useTranslations();
  const locale = useLocale();
  const pages = useOwnPages("/data-requests", dataRequestsResponseSchema);
  const hasPolicy = usePublishedPages().some(({ key }) => key === "privacy");
  const [said, setSaid] = useState("");
  const done = (words: string) => {
    setSaid(words);
    void pages.reload();
  };
  const running = (kind: DataRequest["kind"]) => pages.items.some((one) => one.kind === kind && isOpen(one));
  const message = (isOptional: boolean): ActionField => ({ name: "message", label: t("message"), help: t("messageHelp"), kind: "long", isOptional });
  const shared = { schema: openDataRequestSchema, reply: dataRequestSchema, onOutdated: () => void pages.reload() };
  const body = (kind: DataRequest["kind"], words: string, more = {}) => ({ path: "/data-requests" as const, body: { kind, message: words, ...more } });
  const sent = ({ number, answerBy }: DataRequest) => done(t("sent", { number, day: shownDay(locale, momentOf(answerBy)) }));
  return (
    <PageFrame title={t("title")} intro={t("intro")} back={{ href: linkedPagePath(locale, "account"), label: all("account.title") }}>
      <Said>{said}</Said>
      {hasPolicy && (
        <p>
          <Link href={linkedPagePath(locale, "policy", { policy: "privacy" })}>{all("account.ownDataPolicy")}</Link>
        </p>
      )}
      <Section title={t("ask")}>
        <Ask kind="copy" isRunning={running("copy")}>
          <Action {...shared} id="data copy" label={t("start.copy")} fields={[message(true)]} call={({ message }) => body("copy", message || t("copyWords"))} onDone={sent} />
        </Ask>
        <Ask kind="correction" isRunning={running("correction")}>
          <Action {...shared} id="data correction" label={t("start.correction")} fields={[message(false)]} call={({ message }) => body("correction", message ?? "")} onDone={sent} />
        </Ask>
        <Ask kind="deletion" isRunning={running("deletion")}>
          <Action
            {...shared}
            id="data deletion"
            label={t("start.deletion")}
            isHeld
            intro={<WhatHappens />}
            fields={[{ name: "givesUp", label: t("givesUp"), help: t("givesUpHelp"), kind: "yesNo" }, message(true)]}
            // The words say it too, because the person sees only the words again.
            call={({ givesUp, message }) => body("deletion", [message || t("deletionWords"), t(givesUp === "yes" ? "givesUpWords" : "keepsWords")].join("\n\n"), { givesUpAccess: givesUp === "yes" })}
            onDone={sent}
          />
        </Ask>
      </Section>
      <Section title={t("mine")}>
        <ListOfPages pages={pages} label={t("mine")} empty={t("none")}>
          {(request) => <One key={request.id} request={request} onDone={done} />}
        </ListOfPages>
      </Section>
    </PageFrame>
  );
}

function Ask({ kind, isRunning, children }: { kind: DataRequest["kind"]; isRunning: boolean; children: ReactNode }) {
  const t = useTranslations("dataRequests");
  return (
    <div className={commerce.item}>
      <h3>{t(`kinds.${kind}`)}</h3>
      <p>{t(`help.${kind}`)}</p>
      {isRunning ? <p className={commerce.note}>{t("running")}</p> : children}
    </div>
  );
}

/** What is deleted, and what the law or a purpose that goes on keeps. */
function WhatHappens() {
  const t = useTranslations("dataRequests");
  return (
    <>
      <p>{t("happens")}</p>
      <ul className={commerce.plain}>
        {dataGroups.map((group) => (
          <li key={group}>
            <strong>{t(`groups.${group}`)}</strong>: {t(`fate.${group}`)}
          </li>
        ))}
      </ul>
      <p>{t("cannotUndo")}</p>
    </>
  );
}

const looks = { open: "wait", inWork: "wait", done: "good", refused: undefined, withdrawn: undefined } as const;

function One({ request: { id, number, kind, state, message, createdAt, answerBy, answer, copy, canWithdraw }, onDone }: { request: DataRequest; onDone: (words: string) => void }) {
  const t = useTranslations("dataRequests");
  const locale = useLocale();
  const path = `/data-requests/${encodeURIComponent(id)}` as const;
  return (
    <li className={commerce.item}>
      <p className={commerce.row}>
        <strong>
          {t(`kinds.${kind}`)} · {number}
        </strong>
        <StateBadge look={looks[state]}>{t(`states.${state}`)}</StateBadge>
      </p>
      <p className={commerce.note}>
        {t("askedAt", { time: shownMoment(locale, createdAt) })} {(state === "open" || state === "inWork") && t("answerBy", { day: shownDay(locale, momentOf(answerBy)) })}
      </p>
      <p className={commerce.words}>{message}</p>
      {answer && (
        <div className={commerce.box}>
          <strong>{t("answer")}</strong>
          <p className={commerce.words}>{answer}</p>
        </div>
      )}
      {kind === "deletion" && state === "refused" && <p>{t("accountStays")}</p>}
      {copy && (
        <>
          <p>{t("copyReady", { time: shownMoment(locale, copy.endsAt) })}</p>
          <Action
            id={`copy ${id}`}
            label={t("openCopy")}
            named={number}
            call={() => ({ path: `${path}/copy` })}
            reply={z.record(z.string(), z.unknown())}
            onDone={(file) => {
              saveFile(`${number}.json`, JSON.stringify(file, null, 2), "application/json");
              onDone(t("copySaved"));
            }}
          />
        </>
      )}
      {canWithdraw && <Action id={`withdraw ${id}`} label={t("withdraw")} named={number} intro={t("withdrawHelp")} call={() => ({ path: `${path}/withdraw` })} onDone={() => onDone(t("withdrawn", { number }))} onOutdated={() => onDone(t("changedElsewhere"))} />}
    </li>
  );
}
