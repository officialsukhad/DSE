"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { decideQuestionsRequestSchema, gameQuestionContentSchema, gameQuestionStates, gameQuestionsResponseSchema, saveHintRequestSchema, type GameQuestion } from "../../contracts/daily-game";
import { useOwn } from "../account/use-own";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, Said, Section, StateBadge } from "../commerce/parts";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { FormProblem } from "../identity/form-problem";
import { Excerpt } from "../learning/question-bank-page";
import { QuestionWithAnswers } from "../learning/question-view";
import { momentOf } from "../learning/time";
import { Action } from "../operations/action";
import { useSubjects } from "../planning/use-subjects";
import { useWorkspaceViewer } from "../shell/workspace-frame";

const any = "-";
const decisions = ["approve", "reserve", "refuse", "withdraw"] as const;
const looks = { waiting: "wait", approved: "good", reserve: "good", refused: undefined, withdrawn: undefined } as const;
/** The server allows only these to be approved, or kept in reserve. */
const isReady = ({ isBilingual, isInTest }: GameQuestion) => isBilingual && !isInTest;

/** Offered questions, with the first words of each. */
export function GameQuestions({ workspace }: { workspace: "tutor" | "content" | "admin" }) {
  const t = useTranslations("staffGame");
  const subjects = useSubjects();
  const importId = useSearchParams().get("import");
  const [subject, setSubject] = useState(any);
  const [state, setState] = useState<string>(workspace === "tutor" ? any : "waiting");
  const path = withQuery("/game-questions", { subject: subject === any ? undefined : subject, state: state === any ? undefined : state, importId: importId ?? undefined });
  return (
    <>
      {importId && <p>{t("ofImport")}</p>}
      <div role="search" aria-label={t("filters")} className={commerce.filters}>
        <Select label={t("subject")} placeholder={t("all")} options={[{ id: any, label: t("all") }, ...subjects.with([])]} value={subject} onChange={(id) => setSubject(String(id))} />
        <Select label={t("state")} placeholder={t("all")} options={[{ id: any, label: t("all") }, ...gameQuestionStates.map((id) => ({ id, label: t(`states.${id}`) }))]} value={state} onChange={(id) => setState(String(id))} />
      </div>
      <Offered key={path} path={path} canApprove={workspace !== "tutor"} />
    </>
  );
}

function Offered({ path, canApprove }: { path: `/${string}`; canApprove: boolean }) {
  const t = useTranslations("staffGame");
  const pages = useOwnPages<GameQuestion>(path, gameQuestionsResponseSchema);
  const mayApprove = useWorkspaceViewer()?.permissions.includes("game.approve") && canApprove;
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [said, setSaid] = useState("");
  const chosen = pages.items.filter(({ id }) => picked.includes(id));
  const free = pages.items.filter(({ canDecide }) => canDecide);
  const notReady = chosen.filter((one) => !isReady(one)).length;
  return (
    <>
      <Said>{said}</Said>
      {mayApprove && free.length > 0 && (
        <Section title={t("decide")}>
          <Checkbox label={t("chooseAll", { count: free.length })} isSelected={chosen.length === free.length} isIndeterminate={chosen.length > 0 && chosen.length < free.length} onChange={(isOn) => setPicked(isOn ? free.map(({ id }) => id) : [])} />
          <p role="status">{t("chosen", { count: chosen.length })}</p>
          {notReady > 0 && <p>{t("notReady", { count: notReady })}</p>}
          <div className={commerce.row}>
            {decisions.map((action) => (
              <Action
                key={action}
                id={`game ${action}`}
                label={t(`decisions.${action}`)}
                isDisabled={chosen.length === 0 || (notReady > 0 && (action === "approve" || action === "reserve"))}
                intro={t(`means.${action}`, { count: chosen.length })}
                fields={[{ name: "note", label: t("note"), help: t("noteHelp"), kind: "long", max: 1000, isOptional: action !== "refuse" }]}
                schema={decideQuestionsRequestSchema}
                call={({ note }) => ({ path: "/game-questions/decisions", body: { action, items: chosen.map(({ id, version }) => ({ id, version })), note: note || null } })}
                onDone={() => {
                  setSaid(t(`decided.${action}`, { count: chosen.length }));
                  setPicked([]);
                  void pages.reload();
                }}
                onOutdated={() => void pages.reload()}
              />
            ))}
          </div>
        </Section>
      )}
      <ListOfPages pages={pages} label={t("questions")} empty={t("none")}>
        {(item) => (
          <OneQuestion
            key={item.id}
            item={item}
            {...(mayApprove && item.canDecide && { isPicked: picked.includes(item.id), onPick: (isOn: boolean) => setPicked(isOn ? [...picked, item.id] : picked.filter((id) => id !== item.id)) })}
            onSaved={(words) => {
              setSaid(words);
              void pages.reload();
            }}
          />
        )}
      </ListOfPages>
    </>
  );
}

type OneProps = { item: GameQuestion; isPicked?: boolean; onPick?: (isOn: boolean) => void; onSaved: (words: string) => void };

function OneQuestion({ item, isPicked = false, onPick, onSaved }: OneProps) {
  const t = useTranslations("staffGame");
  const all = useTranslations();
  const locale = useLocale();
  const canEdit = useWorkspaceViewer()?.permissions.includes("game.edit");
  const [wasOpened, setWasOpened] = useState(false);
  const { id, version, question, number, authorName, state, hint, isBilingual, isInTest, usedOn, canDecide } = item;
  const name = question.excerpt[locale] ?? question.excerpt.en ?? question.excerpt["zh-HK"] ?? question.topic;
  return (
    <li className={commerce.item}>
      <p className={commerce.row}>
        <strong>
          <Excerpt excerpt={question.excerpt} />
        </strong>
        <StateBadge look={looks[state]}>{t(`states.${state}`)}</StateBadge>
      </p>
      <p className={commerce.note}>
        {[question.topic, all(`bank.difficulties.${question.difficulty}`), all("paper.marks", { count: question.marks }), t("byVersion", { name: authorName, number }), usedOn && t("usedOn", { day: shownDay(locale, momentOf(usedOn)) })].filter(Boolean).join(" · ")}
      </p>
      {!isBilingual && <p>{t("oneLanguage")}</p>}
      {isInTest && <p>{t("inTest")}</p>}
      {!canDecide && onPick === undefined && state === "waiting" && <p className={commerce.note}>{t("anotherDecides")}</p>}
      {(["en", "zh-HK"] as const).map((language) => (
        <p key={language} className={commerce.words}>
          <span className={commerce.note}>{t(`hintIn.${language}`)}</span> {hint[language] ? <span lang={language}>{hint[language]}</span> : t("noHint")}
        </p>
      ))}
      <details className={commerce.fold} onToggle={({ currentTarget }) => currentTarget.open && setWasOpened(true)}>
        <summary aria-label={`${t("readQuestion")}: ${name}`}>{t("readQuestion")}</summary>
        {wasOpened && <WholeQuestion id={id} />}
      </details>
      <div className={commerce.row}>
        {onPick && <Checkbox label={t("pick")} aria-label={`${t("pick")}: ${name}`} isSelected={isPicked} onChange={onPick} />}
        {canEdit && state !== "refused" && state !== "withdrawn" && (
          <Action
            id={`hint ${id}`}
            label={t("changeHint")}
            named={name}
            intro={t("hintHelp")}
            fields={(["en", "zh-HK"] as const).map((language) => ({ name: language, label: t(`hintIn.${language}`), kind: "long" as const, max: 500, isOptional: true }))}
            start={{ en: hint.en ?? "", "zh-HK": hint["zh-HK"] ?? "" }}
            schema={saveHintRequestSchema}
            call={(typed) => ({ method: "PUT", path: `/game-questions/${encodeURIComponent(id)}/hint`, body: { version, hint: { en: typed.en || null, "zh-HK": typed["zh-HK"] || null } } })}
            onDone={() => onSaved(t("hintSaved"))}
            onOutdated={() => onSaved("")}
          />
        )}
      </div>
    </li>
  );
}

/** Whoever approves a question reads all of it first: both languages, the right answer and the explanation. */
function WholeQuestion({ id }: { id: string }) {
  const all = useTranslations();
  const { data, failure } = useOwn(`/game-questions/${encodeURIComponent(id)}`, gameQuestionContentSchema);
  if (failure) return <FormProblem failure={failure} waitSeconds={0} />;
  return data ? <QuestionWithAnswers content={data.content} /> : <p role="status" data-loading="">{all("a11y.loadingContent")}</p>;
}
