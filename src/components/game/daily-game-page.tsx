"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { dailyGameSchema, gameAttemptSchema, gameHistoryResponseSchema, type DailyGame } from "../../contracts/daily-game";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownDay, shownList } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame, Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { momentOf } from "../learning/time";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";

/** P22. Today's game of each subject, and the finished ones. Nothing is won here, and a day off is only a day off. */
export function DailyGamePage() {
  return useWorkspaceViewer() ? <Today /> : null;
}

function Today() {
  const t = useTranslations("game");
  const locale = useLocale();
  const { data, failure, reload } = useOwn(withQuery("/daily-game", { locale }), dailyGameSchema);
  // A page left open over midnight shows the new day when someone comes back to it.
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [reload]);
  return (
    <PageFrame title={t("title")} intro={t("intro")} isLoading={!data && !failure} failure={data ? null : failure} onRetry={() => void reload()}>
      {data && (
        <>
          {data.items.length === 0 ? (
            <StateMessage kind="empty" title={t("noSubjects")} message={t("noSubjectsHelp")} actions={<Link href={destinationPath(locale, "public", "courses")}>{t("seeCourses")}</Link>} />
          ) : (
            <Section title={t("today")}>
              <p className={commerce.note}>{t("until", { day: shownDay(locale, momentOf(data.day)) })}</p>
              <ul aria-label={t("today")} className={commerce.list}>
                {data.items.map((item) => (
                  <OneSubject key={item.subject} item={item} isFirst={item === data.items.find(({ state }) => state === "ready" || state === "open")} reload={() => void reload()} />
                ))}
              </ul>
            </Section>
          )}
          <Earlier items={data.items} />
        </>
      )}
    </PageFrame>
  );
}

function OneSubject({ item, isFirst, reload }: { item: DailyGame["items"][number]; isFirst: boolean; reload: () => void }) {
  const t = useTranslations("game");
  const locale = useLocale();
  const router = useRouter();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const { subject, subjectName, state, questions, attemptId, streakDays, bestStreakDays } = item;
  const open = (gameId: string) => router.push(linkedPagePath(locale, "game", { gameId }));
  const start = async () => {
    if (attemptId) return open(attemptId);
    const result = await send({ method: "POST", path: withQuery("/game-attempts", { locale }), body: { subject }, reply: gameAttemptSchema, isKeyed: true });
    if (result?.ok) open(result.data.id);
    else if (result) reload();
  };
  return (
    <li className={commerce.item}>
      <p className={commerce.row}>
        <strong>{subjectName}</strong>
        <StateBadge look={state === "done" ? "good" : state === "open" ? "wait" : undefined}>{t(`state.${state}`)}</StateBadge>
        {questions && <span className={commerce.note}>{t("questions", { count: questions })}</span>}
      </p>
      {state === "noSet" && <p>{t("noSetHelp")}</p>}
      <p className={commerce.note}>
        {t("streak", { count: streakDays })} {bestStreakDays > streakDays && t("best", { count: bestStreakDays })}
      </p>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      {(state === "ready" || state === "open") && (
        <div>
          <Button variant={isFirst ? "primary" : "outline"} aria-label={`${t(state === "ready" ? "start" : "goOn")}: ${subjectName}`} isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void start()}>
            {t(state === "ready" ? "start" : "goOn")}
          </Button>
        </div>
      )}
      {state === "done" && attemptId && <Link href={linkedPagePath(locale, "game", { gameId: attemptId })}>{t("seeResult")}</Link>}
    </li>
  );
}

const everything = "-";

function Earlier({ items }: { items: DailyGame["items"] }) {
  const t = useTranslations("game");
  const all = useTranslations();
  const locale = useLocale();
  const [subject, setSubject] = useState(everything);
  const path = withQuery("/game-attempts", { locale, subject: subject === everything ? undefined : subject });
  return (
    <Section title={t("earlier")}>
      {items.length > 1 && (
        <div className={commerce.filters}>
          <Select label={t("subject")} placeholder={t("subject")} options={[{ id: everything, label: t("allSubjects") }, ...items.map(({ subject: id, subjectName }) => ({ id, label: subjectName }))]} value={subject} onChange={(id) => setSubject(String(id))} />
        </div>
      )}
      <OwnList key={path} path={path} reply={gameHistoryResponseSchema} label={t("earlier")} empty={<p className={commerce.note}>{t("noEarlier")}</p>}>
        {({ attemptId, subjectName, day, marks, outOf }) => (
          <li key={attemptId} className={commerce.item}>
            <Link href={linkedPagePath(locale, "game", { gameId: attemptId })} className={commerce.name}>
              {shownList(locale, [subjectName, shownDay(locale, momentOf(day))])}
            </Link>
            <span className={commerce.note}>{all("study.marks", { marks, outOf })}</span>
          </li>
        )}
      </OwnList>
    </Section>
  );
}
