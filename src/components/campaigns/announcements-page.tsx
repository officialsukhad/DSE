"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import {
  announcementActionRequestSchema,
  announcementStates,
  createAnnouncementRequestSchema,
  managedAnnouncementSchema,
  managedAnnouncementsResponseSchema,
  saveAnnouncementRequestSchema,
  type ManagedAnnouncement,
} from "../../contracts/campaigns";
import { coursesResponseSchema } from "../../contracts/catalogue";
import { managedCoursesResponseSchema } from "../../contracts/publishing";
import { signedInWorkspaces, type SignedInWorkspace } from "../../contracts/routes";
import { locales } from "../../i18n/locales";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { CheckboxGroup } from "../controls/checkbox-group";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import type { Failure } from "../identity/api-client";
import { useRequest } from "../identity/use-request";
import { KeptForm } from "../learning/kept-form";
import { Action } from "../operations/action";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { BothField } from "../publishing/fields";
import { momentOf, shownIn } from "../publishing/form-values";
import { focusField } from "../publishing/problem-list";
import { NeedsPermission } from "../publishing/staff-frame";
import { useAll } from "../publishing/use-all";
import { useDraft } from "../publishing/use-draft";
import { TargetFields, targetForm, targetOf } from "./target";

type Workspace = "tutor" | "admin" | "marketing";
type Course = { id: string; label: string };
type Courses = { items: Course[] | null; hasFailed: boolean; reload: () => void };

/** A tutor writes to their own courses only. */
function useCourses(workspace: Workspace): Courses {
  const locale = useLocale();
  const isTutor = workspace === "tutor";
  const own = useAll(isTutor ? withQuery("/managed-courses", { view: "own" }) : null, managedCoursesResponseSchema);
  const onSale = useAll(isTutor ? null : withQuery("/courses", { locale }), coursesResponseSchema);
  return isTutor
    ? { ...own, items: own.items?.map(({ id, title }) => ({ id, label: shownIn(locale, title) })) ?? null }
    : { ...onSale, items: onSale.items?.map(({ id, title }) => ({ id, label: title })) ?? null };
}

export function AnnouncementsPage({ workspace }: { workspace: Workspace }) {
  return (
    <NeedsPermission anyOf={["announcement.send"]}>
      <Announcements workspace={workspace} />
    </NeedsPermission>
  );
}

const looks = { draft: undefined, scheduled: "wait", sent: "good", withdrawn: undefined } as const;

function Announcements({ workspace }: { workspace: Workspace }) {
  const t = useTranslations("announcements");
  const courses = useCourses(workspace);
  const [open, setOpen] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [round, setRound] = useState(0);
  const again = () => setRound((count) => count + 1);
  const done = (words: string) => {
    setOpen(null);
    setSaid(words);
    again();
  };
  const form = { workspace, courses, onOutdated: again, onClose: () => setOpen(null), onSaved: () => done(t("saved")) };
  return (
    <PageFrame title={t("title")} intro={t(workspace === "tutor" ? "tutorIntro" : "intro")} isWide>
      <Said>{said}</Said>
      {open === "new" ? (
        <section aria-label={t("new")}>
          <h2>{t("new")}</h2>
          <AnnouncementForm {...form} announcement={null} />
        </section>
      ) : (
        <div>
          <Button variant="primary" onPress={() => setOpen("new")}>
            {t("new")}
          </Button>
        </div>
      )}
      <StaffList key={round} path="/managed-announcements" reply={managedAnnouncementsResponseSchema} label={t("title")} empty={t("none")} choices={[{ key: "state", label: t("state"), options: announcementStates.map((id) => ({ id, label: t(`states.${id}`) })) }]}>
        {(announcement) =>
          open === announcement.id ? (
            <li key={announcement.id} className={commerce.item}>
              <AnnouncementForm {...form} announcement={announcement} />
            </li>
          ) : (
            <AnnouncementCard key={announcement.id} announcement={announcement} courses={courses} onEdit={() => setOpen(announcement.id)} onOutdated={again} onDone={done} />
          )
        }
      </StaffList>
    </PageFrame>
  );
}

function useAudienceWords(courses: Courses) {
  const t = useTranslations("announcements");
  const names = useTranslations("workspace");
  return (audience: ManagedAnnouncement["audience"]) => {
    if (audience.kind === "students") return t("toStudents");
    if (audience.kind === "staff") return t("toStaff", { who: audience.workspaces.map((one) => names(one)).join(", ") });
    return t("toCourse", { title: courses.items?.find(({ id }) => id === audience.courseId)?.label ?? t("aCourse") });
  };
}

type CardProps = { announcement: ManagedAnnouncement; courses: Courses; onEdit: () => void; onDone: (words: string) => void; onOutdated: () => void };

function AnnouncementCard({ announcement, courses, onEdit, onDone, onOutdated }: CardProps) {
  const t = useTranslations("announcements");
  const locale = useLocale();
  const audienceWords = useAudienceWords(courses);
  const { id, version, title, words, audience, target, isMarketing, alsoEmail, state, sendAt, sentAt, reaches, read, byName, actions } = announcement;
  const name = shownIn(locale, title);
  /** The server refuses an email to many while the day's room for email is too small. */
  const explain = (failure: Failure) => (failure.code === "VALIDATION_FAILED" && failure.fields.some(({ path }) => path === "alsoEmail") ? t("noRoomForEmail") : undefined);
  return (
    <li className={commerce.item}>
      <p className={commerce.row}>
        <strong>{name}</strong>
        <StateBadge look={looks[state]}>{t(`states.${state}`)}</StateBadge>
      </p>
      <p className={commerce.note}>{[audienceWords(audience), t("by", { name: byName }), isMarketing && t("onlyAgreed"), alsoEmail && t("withEmail")].filter(Boolean).join(" · ")}</p>
      {state === "scheduled" && sendAt && <p>{t("goesAt", { time: shownMoment(locale, sendAt) })}</p>}
      {sentAt && <p>{t("sentTo", { time: shownMoment(locale, sentAt), count: reaches, read })}</p>}
      {(state === "draft" || state === "scheduled") && <p>{t("wouldReach", { count: reaches })}</p>}
      <details className={commerce.fold}>
        <summary>{t("bothLanguages")}</summary>
        {locales.map((language) => (
          <div key={language} lang={language}>
            <strong>{title[language]}</strong>
            <p className={commerce.words}>{words[language]}</p>
          </div>
        ))}
        {target.kind !== "none" && <p>{t("hasLink")}</p>}
      </details>
      <div className={commerce.row}>
        {state === "draft" && (
          <Button variant="outline" aria-label={`${t("edit")}: ${name}`} onPress={onEdit}>
            {t("edit")}
          </Button>
        )}
        {actions.map((action) => (
          <Action
            key={action}
            id={`announcement ${id} ${action}`}
            label={t(`actions.${action}`)}
            named={name}
            intro={action === "withdraw" ? t("withdrawHelp") : t("sendHelp", { count: reaches })}
            isHeld={action !== "schedule"}
            {...(action === "schedule" && { fields: [{ name: "sendAt", label: t("sendAt"), help: t("hongKongTime"), kind: "moment" as const }] })}
            schema={announcementActionRequestSchema}
            reply={managedAnnouncementSchema}
            call={(typed) => ({ path: `/managed-announcements/${encodeURIComponent(id)}/actions`, body: { action, version, sendAt: action === "schedule" ? momentOf(typed.sendAt ?? "") : null } })}
            explain={explain}
            onOutdated={onOutdated}
            onDone={() => onDone(t(`actionDone.${action}`))}
          />
        ))}
      </div>
    </li>
  );
}

const both = { en: "", "zh-HK": "" };
const formOf = (announcement: ManagedAnnouncement | null) => {
  const audience = announcement?.audience;
  return {
    title: announcement?.title ?? both,
    words: announcement?.words ?? both,
    kind: audience?.kind ?? ("course" as "course" | "students" | "staff"),
    courseId: audience?.kind === "course" ? audience.courseId : "",
    workspaces: audience?.kind === "staff" ? audience.workspaces : ([] as SignedInWorkspace[]),
    target: targetForm(announcement?.target ?? { kind: "none" }),
    isMarketing: announcement?.isMarketing ?? false,
    alsoEmail: announcement?.alsoEmail ?? false,
  };
};

const staffWorkspaces = signedInWorkspaces.filter((one) => one !== "student");

type FormProps = { workspace: Workspace; courses: Courses; announcement: ManagedAnnouncement | null; onSaved: () => void; onOutdated: () => void; onClose: () => void };

function AnnouncementForm({ workspace, courses, announcement, onSaved, onOutdated, onClose }: FormProps) {
  const t = useTranslations("announcements");
  const all = useTranslations();
  const locale = useLocale();
  const work = useDraft(`announcement ${announcement?.id ?? "new"}`, announcement?.version ?? 0, formOf(announcement));
  const { form, change } = work;
  const request = useRequest();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const kinds = workspace === "tutor" ? (["course"] as const) : (["course", "students", "staff"] as const);
  const options = [...(courses.items ?? [])];
  if (form.courseId && !options.some(({ id }) => id === form.courseId)) options.push({ id: form.courseId, label: t("aCourse") });
  const save = async () => {
    const { kind, courseId, workspaces, target, title, words, isMarketing, alsoEmail } = form;
    const body = {
      title: { en: title.en.trim(), "zh-HK": title["zh-HK"].trim() },
      words: { en: words.en.trim(), "zh-HK": words["zh-HK"].trim() },
      audience: kind === "course" ? { kind, courseId } : kind === "staff" ? { kind, workspaces } : { kind },
      target: targetOf(target),
      isMarketing,
      alsoEmail,
      ...(announcement && { version: announcement.version }),
    };
    const checked = (announcement ? saveAnnouncementRequestSchema : createAnnouncementRequestSchema).safeParse(body);
    const wrong = checked.success ? {} : errorsOfInput(all, checked.error, body);
    if (wrong["audience.workspaces"]) wrong["audience.workspaces"] = t("chooseStaff");
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return focusField(Object.keys(wrong)[0]!);
    const result = await request.send({
      method: announcement ? "PUT" : "POST",
      path: announcement ? `/managed-announcements/${encodeURIComponent(announcement.id)}` : "/managed-announcements",
      body,
      reply: managedAnnouncementSchema,
      isKeyed: !announcement,
    });
    if (!result) return;
    if (result.ok) {
      work.drop();
      return onSaved();
    }
    if (result.failure.code === "VALIDATION_FAILED") {
      const { alsoEmail: noRoom, target: wrongTarget, ...others } = errorsOfReply(all, result.failure.fields);
      setErrors({ ...others, ...(noRoom && { alsoEmail: t("noRoomForEmail") }), ...(wrongTarget && { "target.slug": wrongTarget }) });
    }
    if (result.failure.code === "CONFLICT") onOutdated();
  };
  return (
    <KeptForm
      work={work}
      request={{ ...request, isGone: false, save }}
      errors={errors}
      label={t("save")}
      onSave={() => void save()}
      onClose={onClose}
      other={
        announcement && (
          <>
            <strong>{shownIn(locale, announcement.title)}</strong>
            <p className={commerce.words}>{shownIn(locale, announcement.words)}</p>
          </>
        )
      }
    >
      <div className={commerce.fields}>
        {kinds.length > 1 && <Select name="audience.kind" label={t("audience")} placeholder={all("shared.choose")} options={kinds.map((id) => ({ id, label: t(`kinds.${id}`) }))} value={form.kind} onChange={(kind) => change({ kind: kind as typeof form.kind })} />}
        {form.kind === "course" && (
          <Select name="audience.courseId" label={t("course")} placeholder={all("shared.choose")} {...(courses.hasFailed && { help: t("noCourses") })} options={options} value={form.courseId || null} onChange={(id) => change({ courseId: String(id) })} />
        )}
      </div>
      {courses.hasFailed && form.kind === "course" && (
        <div>
          <Button variant="outline" onPress={courses.reload}>
            {all("action.tryAgain")}
          </Button>
        </div>
      )}
      {form.kind === "staff" && (
        <CheckboxGroup name="audience.workspaces" label={t("whichStaff")} options={staffWorkspaces.map((id) => ({ id, label: all(`workspace.${id}`) }))} value={form.workspaces} onChange={(chosen) => change({ workspaces: staffWorkspaces.filter((one) => chosen.includes(one)) })} />
      )}
      <BothField name="title" label={t("announcementTitle")} value={form.title} onChange={(title) => change({ title })} />
      {locales.map((language) => (
        <TextField
          key={language}
          name={`words.${language}`}
          label={all("publishing.inLanguage", { field: t("words"), language: all(`publishing.language.${language}`) })}
          lang={language}
          rows={6}
          maxLength={4000}
          value={form.words[language]}
          onChange={(typed) => change({ words: { ...form.words, [language]: typed } })}
        />
      ))}
      <TargetFields value={form.target} onChange={(target) => change({ target })} />
      <Checkbox name="isMarketing" label={t("isMarketing")} help={t("marketingHelp")} isSelected={form.isMarketing} onChange={(isMarketing) => change({ isMarketing })} />
      <Checkbox name="alsoEmail" label={t("alsoEmail")} help={t("emailHelp")} isSelected={form.alsoEmail} onChange={(alsoEmail) => change({ alsoEmail })} />
    </KeptForm>
  );
}
