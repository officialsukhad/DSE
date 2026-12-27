import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import {
  maximumEntriesInADay, type createEntryRequestSchema, type PlanEntries, type planEntriesQuerySchema, type PlanEntry, type PlanProposal, type planProposalRequestSchema,
  type PlanSettings, type saveEntryRequestSchema, type savePlanRequestSchema, type StudyPlan, type studySessionRequestSchema,
} from "../../contracts/planner";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import type { Session } from "../identity/session";
import { wakeJobs } from "../jobs/run";
import { mostTasks } from "../learning/revision-tasks";
import { once } from "../publishing/once";
import { dayAfter, daysBetween, placeMaterial, placeMissed, weekdayOf, type About, type Facts, type Material } from "./place";

/** How far a plan reaches, today included, and how long a proposal can be accepted. */
const planDays = 28;
const proposalLasts = "1 hour";

async function findPlan(transaction: Transaction<PersonTables>): Promise<StudyPlan> {
  const { rows } = await sql<{ plan: StudyPlan }>`select app.my_study_plan() as plan`.execute(transaction);
  return rows[0]!.plan;
}

export const readStudyPlan = (session: Session): Promise<StudyPlan> => asSignedIn(session, findPlan);

export async function saveStudyPlan(session: Session, { version, settings, reminders }: z.infer<typeof savePlanRequestSchema>): Promise<StudyPlan> {
  const saved = await asSignedIn(session, async (transaction) => {
    await sql`select app.save_study_plan(${version}, ${JSON.stringify(settings)}::jsonb, ${reminders.dailyAt}, ${reminders.weekly})`.execute(transaction);
    return findPlan(transaction);
  });
  // So that the queue also wakes the server at the new time.
  if (reminders.dailyAt !== null || reminders.weekly) afterReply("jobs.failed", wakeJobs);
  return saved;
}

// ---- Entries ----

type Row = PlanEntry & { readonly thing: string | null; readonly isRevision: boolean };
const toEntry = ({ id, version, kind, title, subject, day, startsAt, minutes, isDone, isMissed, source, isKept, reason, link }: Row): PlanEntry => ({
  id, version, kind, title, subject, day, startsAt, minutes, isDone, isMissed, source, isKept, reason, link,
});

export function readEntries(session: Session, { from, to, locale }: z.infer<typeof planEntriesQuerySchema>): Promise<PlanEntries> {
  const length = daysBetween(from, to) + 1;
  if (length < 1 || length > 42) throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "to", code: "INVALID_FORMAT" }] });
  return asSignedIn(session, async (transaction) => {
    const { settings, today } = await findPlan(transaction);
    const { rows } = await sql<Row>`
      select * from app.my_plan_entries where day between ${from} and ${to} order by day, starts_at nulls last, is_kept desc, id
    `.execute(transaction);
    const { rows: missed } = await sql<{ count: number }>`
      select count(*)::integer as count from app.my_plan_entries where is_missed and day < ${from}
    `.execute(transaction);
    const { rows: fixed } = await sql<PlanEntries["fixed"][number]>`
      select 'taskDue' as kind, tasks.content -> 'title' ->> ${locale} as title, versions.subject, to_char(app.day_in_hong_kong(tasks.due_at), 'YYYY-MM-DD') as day,
        to_char(tasks.due_at at time zone 'Asia/Hong_Kong', 'HH24:MI') as starts_at, tasks.id as task_id
      from app.open_tasks() tasks join app.my_course_subjects versions on versions.course_id = tasks.course_id
      where tasks.versions = 0 and tasks.due_at >= app.start_of_day(${from}::date) and tasks.due_at < app.start_of_day(${to}::date + 1)
      union all
      select 'exam', dates.value -> 'title' ->> ${locale}, dates.value ->> 'subject', dates.value ->> 'day', dates.value ->> 'startsAt', null
      from app.published_releases releases, jsonb_array_elements(releases.items) dates
      where releases.kind = 'examDates' and releases.year = ${settings?.examYear ?? null} and dates.value ->> 'day' between ${from} and ${to}
        and (dates.value ->> 'subject' is null or dates.value ->> 'subject' = any (${settings?.subjects.map(({ subject }) => subject) ?? []}))
      order by day, starts_at nulls last, title
    `.execute(transaction);
    return {
      entries: rows.map(toEntry),
      fixed,
      days: Array.from({ length }, (_, place) => dayAfter(from, place)).map((day) => ({
        day,
        plannedMinutes: rows.filter((entry) => entry.day === day).reduce((sum, { minutes }) => sum + minutes, 0),
        availableMinutes: settings?.weekdayMinutes[weekdayOf(day)] ?? 0,
      })),
      missedBefore: from <= today ? missed[0]!.count : 0,
    };
  });
}

async function findEntry(transaction: Transaction<PersonTables>, id: string): Promise<PlanEntry> {
  const { rows } = await sql<Row>`select * from app.my_plan_entries where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toEntry(rows[0]);
}

type Content = Omit<z.infer<typeof saveEntryRequestSchema>, "version" | "isDone">;
const toColumns = ({ kind, title, subject, day, startsAt, minutes }: Content, rest: object) =>
  sql`jsonb_populate_record(null::app.revision_tasks, ${JSON.stringify({ kind, title, subject, due_on: day, starts_at: startsAt, minutes, ...rest })}::jsonb)`;

export const createEntry = (session: Session, entry: z.infer<typeof createEntryRequestSchema>, key: string): Promise<PlanEntry> =>
  asSignedIn(session, async (transaction) => {
    const made = await once(transaction, { personId: session.personId, kind: "planEntries.create", key, body: entry }, async () => {
      const { rows } = await sql<{ id: string }>`
        select app.create_entry(${toColumns(entry, { id: entry.id })}, ${JSON.stringify(entry.link)}::jsonb, ${mostTasks}) as id
      `.execute(transaction);
      return rows[0]!.id;
    });
    return findEntry(transaction, made);
  });

export const saveEntry = (session: Session, id: string, { version, isDone, ...content }: z.infer<typeof saveEntryRequestSchema>): Promise<PlanEntry> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_entry(${toColumns(content, { id, version, is_done: isDone })})`.execute(transaction);
    return findEntry(transaction, id);
  });

export async function removeEntry(session: Session, id: string, version: number): Promise<void> {
  await asSignedIn(session, (transaction) => sql`select app.remove_entry(${id}, ${version})`.execute(transaction));
}

// ---- Proposals ----

const shown = (title: string) => title.slice(0, 200);

export const createProposal = (session: Session, { kind, version }: z.infer<typeof planProposalRequestSchema>, key: string): Promise<PlanProposal> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "planProposals.create", key, body: [kind, version] }, async () => {
      await sql`select app.lock_plan()`.execute(transaction);
      const plan = await findPlan(transaction);
      if (!plan.settings) throw new ApiError("CONFLICT");
      const { proposal, work } = await workOut(transaction, kind, plan.settings, plan.today);
      const { rows } = await sql<{ id: string }>`
        select app.add_proposal(${kind}, ${version}, ${JSON.stringify(proposal)}::jsonb, ${JSON.stringify(work)}::jsonb, ${proposalLasts}::interval) as id
      `.execute(transaction);
      return rows[0]!.id;
    });
    const { rows } = await sql<{ kind: PlanProposal["kind"]; expiresAt: Date; shown: Shown }>`select * from app.my_plan_proposals where id = ${id}`.execute(transaction);
    if (!rows[0]) throw new ApiError("NOT_FOUND");
    return { id, kind: rows[0].kind, expiresAt: rows[0].expiresAt.toISOString(), ...rows[0].shown };
  });

export const acceptProposal = (session: Session, id: string, version: number): Promise<StudyPlan> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.accept_proposal(${id}, ${version}, ${mostTasks})`.execute(transaction);
    return findPlan(transaction);
  });

type Shown = Omit<PlanProposal, "id" | "kind" | "expiresAt">;
interface Work {
  readonly added: readonly object[];
  readonly moved: readonly { readonly id: string; readonly day: string }[];
  readonly removed: readonly string[];
}

async function workOut(transaction: Transaction<PersonTables>, kind: PlanProposal["kind"], settings: PlanSettings, today: string): Promise<{ proposal: Shown; work: Work }> {
  const { rows: entries } = await sql<Row>`select * from app.my_plan_entries where day >= ${today} or not is_done or thing is not null order by day, id`.execute(transaction);
  const ahead = entries.filter(({ day }) => day >= today);
  /** Those that the plan may still move or take away. */
  const own = kind === "plan" ? ahead.filter(({ isKept, isDone }) => !isKept && !isDone) : [];
  const stays = ahead.filter((entry) => !own.includes(entry));
  const kept = new Map<number, number[]>();
  for (const { day, minutes } of stays) kept.set(daysBetween(today, day), [...(kept.get(daysBetween(today, day)) ?? []), minutes]);
  const place = { settings, today, days: planDays, kept, mostInADay: maximumEntriesInADay };
  const summary = {
    to: dayAfter(today, planDays - 1),
    kept: stays.filter(({ isDone }) => !isDone).length,
    overloadedDays: [...kept]
      .map(([day, minutes]) => ({ day: dayAfter(today, day), plannedMinutes: minutes.reduce((sum, each) => sum + each, 0), availableMinutes: settings.weekdayMinutes[weekdayOf(dayAfter(today, day))]! }))
      .filter(({ day, plannedMinutes, availableMinutes }) => plannedMinutes > availableMinutes && daysBetween(today, day) < planDays)
      .sort((one, other) => one.day.localeCompare(other.day)),
  };

  if (kind === "catchUp") {
    // An examination that has passed is not something to catch up on.
    const missed = entries.filter((entry) => entry.isMissed && entry.kind !== "exam");
    const days = placeMissed(missed, place);
    const moved = missed.flatMap(({ id, title, day }) => {
      const to = days.get(id) ?? null;
      return to === null ? [] : [{ entryId: id, title, from: day, to: dayAfter(today, to) }];
    });
    const notPlaced = missed.filter(({ id }) => days.get(id) === null).map(({ title, minutes }) => ({ title, minutes, dueOn: null }));
    return {
      proposal: { ...summary, added: [], moved: moved.slice(0, 500), removed: [], notPlaced: notPlaced.slice(0, 500) },
      work: { added: [], moved: moved.slice(0, 500).map(({ entryId, to }) => ({ id: entryId, day: to })), removed: [] },
    };
  }

  const { rows: refusals } = await sql<{ thing: string }>`select thing from app.my_plan_refusals`.execute(transaction);
  const { placed, notPlaced } = placeMaterial({
    ...place,
    material: await findMaterial(transaction, today),
    taken: new Set([...entries.filter((entry) => !own.includes(entry)), ...refusals].flatMap(({ thing }) => thing ?? [])),
    exams: await findExams(transaction, settings.examYear, today),
  });
  const earlier = new Map(own.map((entry) => [entry.thing!, entry]));
  const matches = placed.map((wish) => {
    const entry = earlier.get(wish.thing);
    return { wish, day: dayAfter(today, wish.day), entry: entry?.minutes === wish.minutes && entry.title === shown(wish.title) ? entry : undefined };
  });
  const added = matches.filter(({ entry }) => !entry).slice(0, 500);
  const moved = matches.flatMap(({ entry, day }) => (entry && entry.day !== day ? [{ entryId: entry.id, title: entry.title, from: entry.day, to: day }] : []));
  const staying = new Set(matches.flatMap(({ entry }) => entry?.id ?? []));
  const removed = own.filter(({ id }) => !staying.has(id));
  return {
    proposal: {
      ...summary,
      added: added.map(({ day, wish }) => ({ kind: wish.kind, title: shown(wish.title), subject: wish.subject, day, startsAt: null, minutes: wish.minutes, reason: wish.reason })),
      moved: moved.slice(0, 500),
      removed: removed.map(({ id, title, day }) => ({ entryId: id, title, day })).slice(0, 500),
      notPlaced: notPlaced.slice(0, 500).map(({ title, minutes, due }) => ({ title: shown(title), minutes, dueOn: due === null ? null : dayAfter(today, due) })),
    },
    work: {
      added: added.map(({ day, wish }) => ({
        kind: wish.kind, title: shown(wish.title), subject: wish.subject, day, minutes: wish.minutes, reason: wish.reason, thing: wish.thing, ...aboutColumns(wish.about),
      })),
      moved: moved.slice(0, 500).map(({ entryId, to }) => ({ id: entryId, day: to })),
      removed: removed.map(({ id }) => id).slice(0, 500),
    },
  };
}

function aboutColumns(about: About) {
  switch (about.kind) {
    case "lesson":
      return { about: about.kind, course_id: about.courseId, lesson_id: about.lessonId };
    case "task":
      return { about: about.kind, task_id: about.taskId };
    case "none":
      return { about: about.kind };
  }
}

async function findMaterial(transaction: Transaction<PersonTables>, today: string): Promise<Material[]> {
  const { rows } = await sql<Omit<Material, "until"> & { until: string | null }>`
    select kind, subject, title, minutes, course_id, lesson_id, task_id, to_char(until, 'YYYY-MM-DD') as until, place from app.plan_material()
  `.execute(transaction);
  return rows.map((row) => ({ ...row, until: row.until === null ? null : daysBetween(today, row.until) }));
}

async function findExams(transaction: Transaction<PersonTables>, year: number, today: string): Promise<Facts["exams"]> {
  const { rows } = await sql<{ subject: string; first: string; last: string }>`
    select dates.value ->> 'subject' as subject, min(dates.value ->> 'day') as first, max(dates.value ->> 'day') as last
    from app.published_releases releases, jsonb_array_elements(releases.items) dates
    where releases.kind = 'examDates' and releases.year = ${year} and dates.value ->> 'subject' is not null group by 1
  `.execute(transaction);
  return new Map(rows.map(({ subject, first, last }) => [subject, { first: daysBetween(today, first), last: daysBetween(today, last) }]));
}

// ---- Study time ----

export async function saveStudySession(session: Session, study: z.infer<typeof studySessionRequestSchema>, key: string): Promise<void> {
  await asSignedIn(session, (transaction) =>
    once(transaction, { personId: session.personId, kind: "studySessions.create", key, body: study }, async () => {
      const { id, entryId, subject, endedAt, seconds } = study;
      await sql`select app.save_study_session(${id}, ${entryId}, ${subject}, ${endedAt}::timestamptz, ${seconds})`.execute(transaction);
      return id;
    }),
  );
}
