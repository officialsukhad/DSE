"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { bankQuestionsResponseSchema, type BankQuestionSummary } from "../../contracts/assessment";
import { offerQuestionsRequestSchema } from "../../contracts/daily-game";
import { useOwnPages } from "../account/use-own-pages";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, Said } from "../commerce/parts";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { Excerpt, QuestionFacts } from "../learning/question-bank-page";
import { Action } from "../operations/action";
import { useSubjects } from "../planning/use-subjects";

const any = "-";
const most = 100;

/** Why a question cannot be in a game, as far as the list can tell. The server looks at the rest. */
const problemOf = ({ latest, kinds, excerpt }: BankQuestionSummary) =>
  latest === null ? "notFinished" : kinds.length !== 1 ? "manyParts" : kinds[0] === "written" ? "written" : !excerpt.en || !excerpt["zh-HK"] ? "oneLanguage" : null;

/** A tutor's own finished questions, to offer for the game. */
export function OfferQuestions() {
  const t = useTranslations("staffGame");
  const subjects = useSubjects();
  const [subject, setSubject] = useState(any);
  const path = withQuery("/bank-questions", { subject: subject === any ? undefined : subject });
  return (
    <div className={commerce.stack}>
      <p>{t("offerHelp")}</p>
      <Select label={t("subject")} placeholder={t("all")} options={[{ id: any, label: t("all") }, ...subjects.with([])]} value={subject} onChange={(id) => setSubject(String(id))} />
      <Bank key={path} path={path} />
    </div>
  );
}

function Bank({ path }: { path: `/${string}` }) {
  const t = useTranslations("staffGame");
  const locale = useLocale();
  const pages = useOwnPages<BankQuestionSummary>(path, bankQuestionsResponseSchema);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [said, setSaid] = useState("");
  return (
    <>
      <Said>{said}</Said>
      <Action
        id="offer"
        label={t("offer")}
        variant="primary"
        isDisabled={picked.length === 0 || picked.length > most}
        intro={t("offerQuestion", { count: picked.length })}
        schema={offerQuestionsRequestSchema}
        call={() => ({ path: "/game-questions", body: { from: "questions", questionIds: picked } })}
        onDone={() => {
          setSaid(t("offered", { count: picked.length }));
          setPicked([]);
        }}
        explain={({ code }) => (code === "ACTION_FORBIDDEN" || code === "VALIDATION_FAILED" ? t("notOffered") : undefined)}
      />
      <ListOfPages pages={pages} label={t("offerTab")} empty={t("bankEmpty")}>
        {(question) => {
          const { id, excerpt } = question;
          const problem = problemOf(question);
          return (
            <li key={id} className={commerce.item}>
              <strong>
                <Excerpt excerpt={excerpt} />
              </strong>
              <QuestionFacts question={question} />
              {problem ? (
                <p className={commerce.note}>{t(`cannot.${problem}`)}</p>
              ) : (
                <Checkbox label={t("pick")} aria-label={`${t("pick")}: ${excerpt[locale] ?? ""}`} isSelected={picked.includes(id)} onChange={(isOn) => setPicked(isOn ? [...picked, id] : picked.filter((one) => one !== id))} />
              )}
            </li>
          );
        }}
      </ListOfPages>
    </>
  );
}
