"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import type { RevisionTask } from "../../contracts/assessment";
import { planEntrySchema, planEntriesResponseSchema, studyPlanSchema, type PlanEntry, type StudyPlan } from "../../contracts/planner";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said } from "../commerce/parts";
import { Button } from "../controls/button";
import { failureWording } from "../identity/failure-wording";
import { FormProblem } from "../identity/form-problem";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { RevisionTasks } from "../learning/revision-tasks";
import { useChanges } from "../learning/use-notes";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import { CalendarGrid, calendarViews, daysOf } from "./calendar-grid";
import { addDays, addMonths, monthName, shortDay } from "./days";
import { EntryCard, FixedDates } from "./entry-card";
import { EntryForm, type OpenForm } from "./entry-form";
import styles from "./planner.module.css";
import { plannerView } from "./planner-store";
import { ProposalPanel } from "./proposal-panel";
import { saveCalendar } from "./save-calendar";
import { SettingsForm } from "./settings-form";
import { StudyTimer } from "./study-timer";

/** P19. The student's own plan. The server says what today is, what was missed and how full each day is. */
export function PlannerPage() {
  return useWorkspaceViewer() ? <Planner /> : null;
}

function Planner() {
  const t = useTranslations("planner");
  const { data: plan, failure, reload, set } = useOwn("/study-plan", studyPlanSchema);
  const [isSetting, setIsSetting] = useState(false);
  const [said, setSaid] = useState("");
  const isNew = plan !== null && plan.settings === null;
  return (
    <PageFrame title={t("title")} intro={t(isNew ? "introNew" : "intro")} isWide={!isNew && !isSetting} isLoading={!plan && !failure} failure={failure} onRetry={() => void reload()}>
      <Said>{said}</Said>
      {plan &&
        (plan.settings === null || isSetting ? (
          <SettingsForm
            plan={plan}
            onOutdated={() => void reload()}
            onSaved={(saved) => {
              set(saved);
              setIsSetting(false);
              setSaid(t("settingsSaved"));
            }}
            {...(!isNew && { onClose: () => setIsSetting(false) })}
          />
        ) : (
          <Plan
            plan={plan}
            onPlanChange={() => void reload()}
            onSettings={() => {
              setSaid("");
              setIsSetting(true);
            }}
          />
        ))}
    </PageFrame>
  );
}

type PlanProps = { plan: StudyPlan; onPlanChange: () => void; onSettings: () => void };

function Plan({ plan, onPlanChange, onSettings }: PlanProps) {
  const t = useTranslations("planner");
  const s = useTranslations("shared");
  const locale = useLocale();
  const shown = useStore(plannerView);
  const { view } = shown;
  const day = shown.day ?? plan.today;
  const days = daysOf(view, day);
  const [from, to] = [days[0]!, days.at(-1)!];
  /** Counted up after every change, so that the days are read again with their new totals. */
  const [changes, setChanges] = useState(0);
  const [asked, setAsked] = useState<"plan" | "catchUp" | null>(null);
  const [form, setForm] = useState<OpenForm | null>(null);
  const [said, setSaid] = useState("");
  const go = (part: Partial<{ view: typeof view; day: string }>) => plannerView.set({ view, day, ...part });
  const step = (count: number) => go({ day: view === "month" ? addMonths(day, count) : addDays(day, view === "week" ? 7 * count : count) });
  const changed = (words = "") => {
    setSaid(words);
    setChanges((before) => before + 1);
  };
  const revision = useChanges<RevisionTask>();
  const range = view === "day" ? shortDay(locale, day) : view === "week" ? t("range", { from: shortDay(locale, from), to: shortDay(locale, to) }) : monthName(locale, day);
  return (
    <>
      <Said>{said}</Said>
      {asked ? (
        <ProposalPanel
          key={asked}
          kind={asked}
          version={plan.version}
          onOutdated={onPlanChange}
          onClose={() => setAsked(null)}
          onAccepted={() => {
            setAsked(null);
            onPlanChange();
            changed(t("accepted"));
          }}
        />
      ) : (
        <div className={`${commerce.box} ${plan.isOutdated ? commerce.warning : ""}`}>
          <p>{t(plan.isOutdated ? "outdated" : "planHelp")}</p>
          <div className={commerce.row}>
            <Button variant="primary" onPress={() => setAsked("plan")}>
              {t("workOut")}
            </Button>
            <Button variant="outline" onPress={onSettings}>
              {t("settings")}
            </Button>
          </div>
        </div>
      )}
      {form && (
        <EntryForm
          key={form.entry?.id ?? "new"}
          open={form}
          today={plan.today}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            changed(t("saved"));
          }}
        />
      )}
      <div className={styles.bar}>
        <h2 aria-live="polite">{range}</h2>
        <div className={commerce.row}>
          <Button variant="outline" aria-label={t(`back.${view}`)} onPress={() => step(-1)}>
            ‹
          </Button>
          <Button variant="outline" onPress={() => go({ day: plan.today })}>
            {s("today")}
          </Button>
          <Button variant="outline" aria-label={t(`next.${view}`)} onPress={() => step(1)}>
            ›
          </Button>
          <div role="group" aria-label={t("view")} className={styles.views}>
            {calendarViews.map((other) => (
              <Button key={other} variant="outline" aria-pressed={view === other} onPress={() => go({ view: other })}>
                {s(`views.${other}`)}
              </Button>
            ))}
          </div>
          <Button variant="outline" onPress={() => setForm({ entry: null, day: view === "day" ? day : plan.today })}>
            {t("add")}
          </Button>
        </div>
      </div>
      <Days
        key={`${from} ${to}`}
        {...{ plan, from, to, day, view, changes }}
        onChanged={changed}
        onCatchUp={() => setAsked("catchUp")}
        onEdit={(entry) => setForm({ entry, day: entry.day })}
        onOpenDay={(other) => go({ view: "day", day: other })}
      />
      <div className={styles.halves}>
        <StudyTimer settings={plan.settings!} />
        <RevisionTasks
          changes={{
            ...revision,
            put(task) {
              revision.put(task);
              changed();
            },
            remove(id) {
              revision.remove(id);
              changed();
            },
          }}
        />
      </div>
    </>
  );
}

type DaysProps = {
  plan: StudyPlan;
  from: string;
  to: string;
  day: string;
  view: (typeof calendarViews)[number];
  changes: number;
  onChanged: (words?: string) => void;
  onCatchUp: () => void;
  onEdit: (entry: PlanEntry) => void;
  onOpenDay: (day: string) => void;
};

function Days({ plan, from, to, day, view, changes, onChanged, onCatchUp, onEdit, onOpenDay }: DaysProps) {
  const t = useTranslations("planner");
  const all = useTranslations();
  const locale = useLocale();
  const { data, failure, reload } = useOwn(withQuery("/study-plan/entries", { locale, from, to }), planEntriesResponseSchema);
  const request = useRequest();
  const { send, waitSeconds, setFailure } = request;
  const [busyId, setBusyId] = useState<string | null>(null);
  const lastAction = useRef(0);
  useEffect(() => {
    if (changes > 0) void reload();
  }, [changes, reload]);
  if (!data) {
    if (!failure) return <p role="status" data-loading="">{all("a11y.loadingContent")}</p>;
    return (
      <StateMessage
        kind="error"
        {...failureWording(all, failure)}
        actions={
          <Button variant="outline" onPress={() => void reload()}>
            {all("action.tryAgain")}
          </Button>
        }
      />
    );
  }

  /** Finishing, moving and removing. An entry that changed somewhere else is shown as it is now, and nothing is lost. */
  const act = async (entry: PlanEntry, change: Partial<Pick<PlanEntry, "day" | "isDone">> | "remove", words: string) => {
    if (busyId) return;
    const mine = ++lastAction.current;
    setBusyId(entry.id);
    const { id, version, kind, title, subject, startsAt, minutes, isDone } = entry;
    const path: `/${string}` = `/study-plan/entries/${encodeURIComponent(id)}`;
    const result =
      change === "remove"
        ? await send({ method: "DELETE", path: `${path}?version=${version}` })
        : await send({ method: "PUT", path, body: { version, kind, title, subject, day: entry.day, startsAt, minutes, isDone, ...change }, reply: planEntrySchema });
    if (mine === lastAction.current) setBusyId(null);
    if (!result) return;
    if (result.ok) return onChanged(words);
    if (!["CONFLICT", "NOT_FOUND"].includes(result.failure.code)) return;
    setFailure(null);
    onChanged(t("changedElsewhere"));
  };
  const missed = data.missedBefore + data.entries.filter(({ isMissed }) => isMissed).length;
  const isEmpty = data.entries.length + data.fixed.length === 0;
  const file = () => {
    const events = [
      ...data.entries.filter(({ isDone }) => !isDone).map(({ id, title, day: on, startsAt, minutes }) => ({ id, title, day: on, startsAt, minutes })),
      ...data.fixed.map(({ kind, title, day: on, startsAt, taskId }) => ({
        id: taskId ?? `${kind}-${on}-${title}`,
        title: `${t(`fixed.${kind}`)}: ${title}`,
        day: on,
        startsAt,
        minutes: null,
      })),
    ];
    saveCalendar(`study-plan-${from}`, t("title"), events);
  };
  return (
    <>
      <FormProblem failure={request.failure} waitSeconds={waitSeconds} />
      {missed > 0 && (
        <div className={`${commerce.box} ${commerce.warning}`}>
          <p>{t("missed", { count: missed })}</p>
          <div>
            <Button variant="outline" onPress={onCatchUp}>
              {t("catchUp")}
            </Button>
          </div>
        </div>
      )}
      {isEmpty && <p>{t(view === "day" ? "emptyDay" : "empty")}</p>}
      <CalendarGrid
        locale={locale}
        view={view}
        day={day}
        today={plan.today}
        todayLabel={all("shared.today")}
        dayButton={(other, number, name) => (
          <Button aria-label={t("openDay", { day: name })} onPress={() => onOpenDay(other)}>
            {number}
          </Button>
        )}
      >
        {(other) => {
          const entries = data.entries.filter((entry) => entry.day === other);
          const fixed = data.fixed.filter((date) => date.day === other);
          const time = data.days.find((date) => date.day === other);
          if (view === "month") {
            const titles = [...fixed, ...entries].map(({ title }) => title);
            return (
              titles.length > 0 && (
                <>
                  <span className={styles.count}>{t("things", { count: titles.length })}</span>
                  <ul className={styles.titles}>
                    {titles.slice(0, 3).map((title, index) => (
                      <li key={index}>{title}</li>
                    ))}
                    {titles.length > 3 && <li>{t("more", { count: titles.length - 3 })}</li>}
                  </ul>
                </>
              )
            );
          }
          return (
            <>
              {time && time.plannedMinutes > 0 && (
                <p className={commerce.note}>
                  {t("time", { planned: time.plannedMinutes, available: time.availableMinutes })}
                  {time.plannedMinutes > time.availableMinutes && <strong className={styles.over}> {t("over", { count: time.plannedMinutes - time.availableMinutes })}</strong>}
                </p>
              )}
              <FixedDates dates={fixed} />
              {entries.length > 0 && (
                <ul className={styles.entries}>
                  {entries.map((entry) => (
                    <EntryCard
                      key={entry.id}
                      entry={entry}
                      today={plan.today}
                      canDrag={view === "week"}
                      isBusy={busyId === entry.id}
                      isDisabled={waitSeconds > 0}
                      onDone={() => void act(entry, { isDone: !entry.isDone }, t(entry.isDone ? "nowOpen" : "nowDone", { title: entry.title }))}
                      onMove={(to) => void (to !== entry.day && act(entry, { day: to }, t("moved", { title: entry.title, day: shortDay(locale, to) })))}
                      onRemove={() => void act(entry, "remove", t("removed", { title: entry.title }))}
                      onEdit={() => onEdit(entry)}
                    />
                  ))}
                </ul>
              )}
            </>
          );
        }}
      </CalendarGrid>
      {!isEmpty && (
        <div>
          <Button variant="outline" onPress={file}>
            {t("file")}
          </Button>
          <p className={commerce.note}>{t("fileHelp")}</p>
        </div>
      )}
    </>
  );
}
