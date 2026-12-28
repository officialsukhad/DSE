"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { answerFeedbackRequestSchema, feedbackKinds, feedbackStates, managedFeedbackResponseSchema, managedFeedbackSchema, tutorRatingsResponseSchema, type ManagedFeedback } from "../../contracts/requests";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { FormProblem } from "../identity/form-problem";
import table from "../learning/table.module.css";
import { Action } from "../operations/action";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { feedbackLooks } from "./own-feedback-page";

type FeedbackWorkspace = "tutor" | "admin" | "support" | "content";

/** Mistakes that readers reported, suggestions, problems, and what students think of the teaching. */
export function StaffFeedbackPage({ workspace }: { workspace: FeedbackWorkspace }) {
  if (workspace === "tutor") return <OwnFeedback />;
  return (
    <NeedsPermission anyOf={["feedback.answer"]}>
      <StaffFeedback workspace={workspace} />
    </NeedsPermission>
  );
}

/** A tutor has the mistakes of their own courses without any right of its own: the server looks at the course. */
function OwnFeedback() {
  return useWorkspaceViewer() && <StaffFeedback workspace="tutor" />;
}

function StaffFeedback({ workspace }: { workspace: FeedbackWorkspace }) {
  const t = useTranslations("staffFeedback");
  const all = useTranslations("feedback");
  const locale = useLocale();
  const [said, setSaid] = useState("");
  const [round, setRound] = useState(0);
  const changed = (words: string) => {
    setSaid(words);
    setRound((count) => count + 1);
  };
  const isTutor = workspace === "tutor";
  return (
    <PageFrame title={t("title")} intro={t(isTutor ? "tutorIntro" : "intro")} isWide>
      <Said>{said}</Said>
      {(isTutor || workspace === "admin") && <Ratings />}
      <Section title={t("list")}>
        <StaffList
          key={round}
          path={withQuery("/managed-feedback", { locale })}
          reply={managedFeedbackResponseSchema}
          label={t("list")}
          empty={t("none")}
          choices={[
            { key: "state", label: t("state"), options: feedbackStates.map((id) => ({ id, label: all(`states.${id}`) })) },
            ...(isTutor ? [] : [{ key: "kind", label: t("kind"), options: feedbackKinds.map((id) => ({ id, label: all(`kinds.${id}`) })) }]),
          ]}
        >
          {(one) => <FeedbackItem key={one.id} feedback={one} onChanged={changed} />}
        </StaffList>
      </Section>
    </PageFrame>
  );
}

export function FeedbackItem({ feedback: { id, version, kind, at, message, stars, state, answer, title, studentName }, onChanged }: { feedback: ManagedFeedback; onChanged: (words: string) => void }) {
  const t = useTranslations("staffFeedback");
  const all = useTranslations("feedback");
  const locale = useLocale();
  return (
    <li className={commerce.item}>
      <p className={commerce.row}>
        <strong>{title ? `${all(`kinds.${kind}`)} · ${title}` : all(`kinds.${kind}`)}</strong>
        <StateBadge look={feedbackLooks[state]}>{all(`states.${state}`)}</StateBadge>
      </p>
      <p className={commerce.note}>
        {studentName ?? t("noName")} · {shownMoment(locale, at)}
      </p>
      {stars && <p>{all("starCount", { count: stars })}</p>}
      {message && <p className={commerce.words}>{message}</p>}
      {answer && (
        <div className={commerce.box}>
          <strong>{all("answer")}</strong>
          <p className={commerce.words}>{answer}</p>
        </div>
      )}
      {state === "open" && (
        <Action
          id={`answer ${id}`}
          label={t("answer")}
          named={title ?? all(`kinds.${kind}`)}
          fields={[
            { name: "state", label: t("result"), kind: "choice", options: [{ id: "done", label: all("states.done") }, { id: "declined", label: all("states.declined") }] },
            { name: "answer", label: t("words"), help: t("wordsHelp"), kind: "long", isOptional: true, max: 2000 },
          ]}
          schema={answerFeedbackRequestSchema}
          reply={managedFeedbackSchema}
          call={(values) => ({ path: withQuery(`/managed-feedback/${encodeURIComponent(id)}/answer`, { locale }), body: { version, state: values.state, answer: values.answer || null } })}
          onDone={() => onChanged(t("answered"))}
          onOutdated={() => onChanged(t("changedElsewhere"))}
        />
      )}
    </li>
  );
}

function Ratings() {
  const t = useTranslations("staffFeedback");
  const locale = useLocale();
  const { data, failure } = useOwn("/tutor-ratings", tutorRatingsResponseSchema);
  return (
    <Section title={t("ratings")}>
      <p className={commerce.note}>{t("ratingsHelp")}</p>
      {failure && <FormProblem failure={failure} waitSeconds={0} />}
      {data?.items.length === 0 && <p>{t("noRatings")}</p>}
      {data && data.items.length > 0 && (
        <div className={table.scroll} tabIndex={0} role="group" aria-label={t("ratings")}>
          <table className={table.table}>
            <thead>
              <tr>
                <th scope="col">{t("course")}</th>
                <th scope="col">{t("count")}</th>
                <th scope="col">{t("average")}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map(({ courseId, title, ratings, average }) => (
                <tr key={courseId}>
                  <th scope="row">{shownIn(locale, title)}</th>
                  <td>{ratings}</td>
                  <td>{average === null ? t("tooFew") : t("outOf", { average })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
