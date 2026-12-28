"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { gameQuestionsResponseSchema, gameSetsResponseSchema, gameSizes, saveGameSetRequestSchema, type GameSet } from "../../contracts/daily-game";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Said, Section, StateBadge } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { failureWording } from "../identity/failure-wording";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { hongKongToday } from "../learning/time";
import { CalendarGrid, daysOf } from "../planning/calendar-grid";
import { addMonths, fullDay, monthName } from "../planning/days";
import { useSubjects } from "../planning/use-subjects";
import { moved, OrderedList } from "../publishing/ordered-list";
import { useAll } from "../publishing/use-all";
import { StateMessage } from "../states/state-message";

/** Under this many days, staff should approve more. */
const enoughDays = 7;

export function GameCalendar() {
  const t = useTranslations("staffGame");
  const subjects = useSubjects();
  const [subject, setSubject] = useState<string | null>(null);
  const [day, setDay] = useState(hongKongToday);
  const chosen = subject ?? subjects.with([])[0]?.id;
  return (
    <div className={commerce.stack}>
      <p>{t("calendarHelp")}</p>
      <Select label={t("subject")} placeholder={t("all")} options={subjects.with([])} value={chosen ?? null} onChange={(id) => setSubject(String(id))} />
      {subjects.hasFailed && <p role="alert">{t("noSubjects")}</p>}
      {chosen && <Month key={`${chosen} ${day}`} subject={chosen} name={subjects.nameOf(chosen)} month={day} onMonth={setDay} />}
    </div>
  );
}

type MonthProps = { subject: string; name: string; month: string; onMonth: (day: string) => void };

function Month({ subject, name, month, onMonth }: MonthProps) {
  const t = useTranslations("staffGame");
  const all = useTranslations();
  const locale = useLocale();
  const days = daysOf("month", month);
  const { data, failure, reload } = useOwn(withQuery("/game-sets", { subject, from: days[0]!, to: days.at(-1)! }), gameSetsResponseSchema);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const setOf = (day: string) => data?.items.find((one) => one.day === day);
  const open = openDay ? setOf(openDay) : undefined;
  return (
    <>
      <div className={commerce.row}>
        <Button aria-label={`${t("earlier")}: ${monthName(locale, addMonths(month, -1))}`} onPress={() => onMonth(addMonths(month, -1))}>
          {t("earlier")}
        </Button>
        <Button aria-label={`${t("later")}: ${monthName(locale, addMonths(month, 1))}`} onPress={() => onMonth(addMonths(month, 1))}>
          {t("later")}
        </Button>
      </div>
      {!data && !failure && <p role="status" data-loading="">{all("a11y.loadingContent")}</p>}
      {failure && !data && (
        <StateMessage
          kind="error"
          {...failureWording(all, failure)}
          actions={
            <Button variant="outline" onPress={() => void reload()}>
              {all("action.tryAgain")}
            </Button>
          }
        />
      )}
      {data && (
        <>
          <p className={data.daysLeft < enoughDays ? commerce.warning : commerce.note}>
            {t("daysLeft", { subject: name, count: data.daysLeft })} {t("reserveLeft", { count: data.reserveLeft })} {data.daysLeft < enoughDays && t("approveMore")}
          </p>
          <CalendarGrid
            locale={locale}
            view="month"
            day={month}
            today={hongKongToday()}
            todayLabel={all("shared.today")}
            dayButton={(other, number, label) => {
              const set = setOf(other);
              return set ? (
                <Button aria-label={`${label}: ${t(`sets.${set.state}`)}`} aria-expanded={openDay === other} onPress={() => setOpenDay(openDay === other ? null : other)}>
                  {number}
                </Button>
              ) : undefined;
            }}
          >
            {(other) => {
              const set = setOf(other);
              return set && <span className={commerce.note}>{t(`short.${set.state}`)}</span>;
            }}
          </CalendarGrid>
          <Said>{said}</Said>
          {open ? (
            <OneSet
              key={open.day}
              set={open}
              onSaved={() => {
                setSaid(t("setSaved", { day: fullDay(locale, open.day) }));
                setOpenDay(null);
                void reload();
              }}
              reload={() => void reload()}
            />
          ) : (
            <p className={commerce.note}>{t("openDay")}</p>
          )}
        </>
      )}
    </>
  );
}

/** The questions of one day in their order. Once the day has begun nobody can change them. */
function OneSet({ set, onSaved, reload }: { set: GameSet; onSaved: () => void; reload: () => void }) {
  const t = useTranslations("staffGame");
  const all = useTranslations();
  const locale = useLocale();
  const { subject, day, version, state, size, questions, players } = set;
  const { items: approved, hasFailed } = useAll(withQuery("/game-questions", { subject, state: "approved" }), gameQuestionsResponseSchema);
  const { values, change, reset } = useFormDraft(`game set ${subject} ${day}`, { size: String(size), ids: questions.map(({ id }) => id) });
  const [isOutdated, setIsOutdated] = useState(false);
  const { send, failure, isPending, waitSeconds, setFailure } = useRequest();
  const known = new Map(questions.map(({ id, topic, excerpt }) => [id, { topic, name: excerpt }]));
  for (const { id, question } of approved ?? []) known.set(id, { topic: question.topic, name: question.excerpt[locale] ?? question.excerpt.en ?? question.excerpt["zh-HK"] ?? question.topic });
  const title = fullDay(locale, day);
  if (state === "fixed") {
    return (
      <Section title={title}>
        <p>
          {t("begun")} {t("players", { count: players })}
        </p>
        <ol className={commerce.plain}>
          {questions.map(({ id, topic, excerpt, isReserve }) => (
            <li key={id}>
              {excerpt} <span className={commerce.note}>{topic}</span> {isReserve && <StateBadge>{t("states.reserve")}</StateBadge>}
            </li>
          ))}
        </ol>
      </Section>
    );
  }
  const left = Number(values.size) - values.ids.length;
  const topics = new Set(values.ids.map((id) => known.get(id)?.topic)).size;
  const free = (approved ?? []).filter(({ id, usedOn, isInTest }) => !values.ids.includes(id) && !isInTest && (usedOn === null || usedOn === day));
  const save = async () => {
    setIsOutdated(false);
    const body = saveGameSetRequestSchema.parse({ version, size: Number(values.size), questionIds: values.ids });
    const result = await send({ method: "PUT", path: `/game-sets/${encodeURIComponent(subject)}/${day}`, body });
    if (result?.ok) {
      reset();
      onSaved();
    } else if (result?.failure.code === "CONFLICT") {
      setFailure(null);
      setIsOutdated(true);
      reload();
    }
  };
  return (
    <Section title={title}>
      <p>{t("setHelp")}</p>
      {isOutdated && <p role="alert">{all("shared.changedElsewhere")}</p>}
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Select label={t("size")} placeholder={t("size")} options={gameSizes.map((id) => ({ id: String(id), label: t("sizeOf", { count: id }) }))} value={values.size} onChange={(id) => change({ size: String(id), ids: values.ids.slice(0, Number(id)) })} />
      {values.ids.length > 0 && (
        <OrderedList
          label={t("setOf", { day: title })}
          items={values.ids.map((id) => ({ key: id, name: known.get(id)?.name ?? t("notApproved"), content: <span className={commerce.note}>{known.get(id)?.topic}</span> }))}
          onMove={(from, to) => change({ ids: moved(values.ids, from, to) })}
          onRemove={(index) => change({ ids: values.ids.filter((_, other) => other !== index) })}
        />
      )}
      {hasFailed && <p role="alert">{t("notLoaded")}</p>}
      {left > 0 && approved && (
        <Select label={t("add")} placeholder={t(free.length > 0 ? "chooseQuestion" : "noneFree")} isDisabled={free.length === 0} options={free.map(({ id }) => ({ id, label: `${known.get(id)!.name} · ${known.get(id)!.topic}` }))} value={null} onChange={(id) => id !== null && change({ ids: [...values.ids, String(id)] })} />
      )}
      <p role="status">{values.ids.length === 0 ? t("serverChooses") : left > 0 ? t("stillShort", { count: left }) : topics < 2 ? t("oneTopic") : t("complete")}</p>
      <div>
        <Button variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void save()}>
          {t("saveSet")}
        </Button>
      </div>
    </Section>
  );
}
