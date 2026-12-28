"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { accessChangeRequestSchema, accessChangeResponseSchema, accessPreviewRequestSchema, accessPreviewSchema, learnersResponseSchema, type AccessPreview, type LearnerAccess, type LearnerSummary } from "../../contracts/operations";
import { managedCoursesResponseSchema } from "../../contracts/publishing";
import { SaveForm } from "../account/save-form";
import { useOwn } from "../account/use-own";
import { shownDay, shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { useTypedSearch } from "../catalogue/use-typed-search";
import commerce from "../commerce/commerce.module.css";
import { Said } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { momentOf } from "../learning/time";
import { Action } from "../operations/action";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { shownIn } from "../publishing/form-values";
import { useAll } from "../publishing/use-all";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import type { Person } from "./chosen-learners";

const kinds = ["grant", "extend", "end", "transfer"] as const;

/** Every course that was ever public. Someone may still have one that is withdrawn. */
export function useCoursesOnSale() {
  const locale = useLocale();
  const { items, hasFailed, reload } = useAll(withQuery("/managed-courses", { view: "all" }), managedCoursesResponseSchema);
  return { hasFailed, reload, options: items?.filter(({ live }) => live !== null).map(({ id, title }) => ({ id, label: shownIn(locale, title) })) ?? null };
}

type AccessChangeProps = {
  /** Unique on the page. */
  id: string;
  people: readonly Person[];
  /** For one learner: what they have, and accounts that may be theirs too. */
  one?: { access: readonly LearnerAccess[]; mayBeSameAs: readonly LearnerSummary[] };
  onDone: (changed: number) => void;
};

/** Every change is worked out by the server and shown before anyone holds the button down. */
export function AccessChange({ id, people, one, onDone }: AccessChangeProps) {
  const t = useTranslations("access");
  const all = useTranslations();
  const locale = useLocale();
  const permissions = useWorkspaceViewer()?.permissions;
  const { values, change, reset } = useFormDraft(`access ${id}`, { kind: "", courseId: "", endsOn: "", toLearnerId: "" });
  const [preview, setPreview] = useState<{ found: AccessPreview; asked: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [said, setSaid] = useState("");
  const request = useRequest();
  const onSale = useCoursesOnSale();
  const offered = kinds.filter((kind) => permissions?.includes(kind === "grant" || kind === "extend" ? "access.grant" : "access.revoke") && (kind !== "transfer" || one));
  const kind = offered.find((one) => one === values.kind) ?? null;
  const own = one?.access.filter(({ canChange }) => canChange).map(({ course }) => ({ id: course.id, label: shownIn(locale, course.title) }));
  const courses = (kind && kind !== "grant" ? own : undefined) ?? onSale.options ?? [];
  const courseId = courses.some((course) => course.id === values.courseId) ? values.courseId : "";
  const needsDay = kind === "grant" || kind === "extend";
  /** A preview counts only for exactly what is asked now. */
  const asked = JSON.stringify([people.map((person) => person.id), kind, courseId, needsDay && values.endsOn, kind === "transfer" && values.toLearnerId]);
  const current = preview?.asked === asked ? preview.found : null;

  const look = async () => {
    setSaid("");
    const missing: Record<string, string> = {};
    if (!kind) missing.kind = all("form.required");
    if (kind && !courseId) missing.courseId = all("form.required");
    if (needsDay && !values.endsOn) missing.endsOn = all("form.required");
    if (kind === "transfer" && !values.toLearnerId) missing.toLearnerId = all("form.required");
    setErrors(missing);
    if (!kind || Object.keys(missing).length > 0) return;
    const body = {
      learnerIds: people.map((person) => person.id),
      change: { change: kind, courseId, ...(needsDay && { endsOn: values.endsOn }), ...(kind === "transfer" && { toLearnerId: values.toLearnerId }) },
    };
    const parsed = accessPreviewRequestSchema.safeParse(body);
    if (!parsed.success) return setErrors(inForm(errorsOfInput(all, parsed.error, body)));
    const result = await request.send({ method: "POST", path: "/access-changes/previews", body, reply: accessPreviewSchema, isKeyed: true });
    if (result?.ok) setPreview({ found: result.data, asked });
    else if (result?.failure.code === "VALIDATION_FAILED") setErrors(inForm(errorsOfReply(all, result.failure.fields)));
  };
  return (
    <div className={commerce.stack}>
      <Said>{said}</Said>
      <SaveForm request={request} errors={errors} saveLabel={t("look")} onSave={() => void look()}>
        <Select name="kind" label={t("what")} placeholder={all("shared.choose")} options={offered.map((id) => ({ id, label: t(`kinds.${id}`) }))} value={kind} onChange={(id) => change({ kind: String(id) })} />
        {kind && (
          <>
            <p className={commerce.note}>{t(`help.${kind}`)}</p>
            {courses.length > 0 ? (
              <Select name="courseId" label={t("course")} placeholder={all("shared.choose")} options={courses} value={courseId || null} onChange={(id) => change({ courseId: String(id) })} />
            ) : (
              <p role="status">{t(onSale.hasFailed ? "noList" : onSale.options === null ? "loadingCourses" : "noCourse")}</p>
            )}
          </>
        )}
        {needsDay && <TextField name="endsOn" type="date" label={t("lastDay")} help={t("lastDayHelp")} value={values.endsOn} onChange={(endsOn) => change({ endsOn })} />}
        {kind === "transfer" && one && <OtherAccount from={people[0]!.id} likely={one.mayBeSameAs} value={values.toLearnerId} onChange={(toLearnerId) => change({ toLearnerId })} />}
      </SaveForm>
      {current && (
        <Preview
          key={current.id}
          preview={current}
          onDone={(changed) => {
            setPreview(null);
            reset();
            setSaid(t("done", { count: changed }));
            onDone(changed);
          }}
          onOutdated={() => {
            setPreview(null);
            setSaid(t("changedSince"));
          }}
        />
      )}
    </div>
  );
}

/** The request holds the change one level down, and the form does not. */
const inForm = (errors: Record<string, string>) => Object.fromEntries(Object.entries(errors).map(([path, words]) => [path.replace(/^change\./, ""), words]));

type PreviewProps = { preview: AccessPreview; onDone: (changed: number) => void; onOutdated: () => void };

function Preview({ preview: { id, expiresAt, change, courseTitle, willChange, skipped }, onDone, onOutdated }: PreviewProps) {
  const t = useTranslations("access");
  const locale = useLocale();
  const course = shownIn(locale, courseTitle);
  const until = (moment: string | null) => (moment ? shownMoment(locale, moment) : t("noAccess"));
  const nameOf = (name: string | null) => name ?? t("noName");
  return (
    <section aria-label={t("preview")} className={commerce.box}>
      <h3>{t("preview")}</h3>
      <p>
        {t(`kinds.${change.change}`)}: {course}
        {"endsOn" in change && ` · ${t("until", { day: shownDay(locale, momentOf(change.endsOn)) })}`}
      </p>
      <People label={t("willChange", { count: willChange.length })}>
        {willChange.map(({ learnerId, name, endsAtNow, endsAtThen }) => (
          <li key={learnerId}>{t("fromTo", { name: nameOf(name), now: until(endsAtNow), then: until(endsAtThen) })}</li>
        ))}
      </People>
      {skipped.length > 0 && (
        <People label={t("skipped", { count: skipped.length })}>
          {skipped.map(({ learnerId, name, why }) => (
            <li key={learnerId}>
              {nameOf(name)}: {t(`why.${why}`)}
            </li>
          ))}
        </People>
      )}
      {willChange.length === 0 ? (
        <p>{t("nobody")}</p>
      ) : (
        <Action
          id={`access preview ${id}`}
          label={t("change", { count: willChange.length })}
          intro={t("told", { time: shownMoment(locale, expiresAt) })}
          fields={[{ name: "reason", label: t("reason"), help: t("reasonHelp"), max: 500 }]}
          isHeld
          variant="primary"
          schema={accessChangeRequestSchema}
          reply={accessChangeResponseSchema}
          call={({ reason }) => ({ path: "/access-changes", body: { previewId: id, reason } })}
          onDone={({ changed }) => onDone(changed)}
          onOutdated={onOutdated}
        />
      )}
    </section>
  );
}

function People({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <strong>{label}</strong>
      <ul aria-label={label} className={commerce.plain}>
        {children}
      </ul>
    </div>
  );
}

const shortestSearch = 3;

type OtherAccountProps = { from: string; likely: readonly LearnerSummary[]; value: string; onChange: (id: string) => void };

/** The other account of the same person: one that looks the same, or one found by its email. */
function OtherAccount({ from, likely, value, onChange }: OtherAccountProps) {
  const t = useTranslations("access");
  const [search, setSearch] = useState("");
  const typed = useTypedSearch("", (text) => setSearch(text.length < shortestSearch ? "" : text));
  return (
    <div className={commerce.stack}>
      <TextField type="search" label={t("findAccount")} help={t("findAccountHelp")} autoComplete="off" maxLength={100} {...typed.fieldProps} />
      {search ? <Found key={search} search={search} from={from} value={value} onChange={onChange} /> : <Accounts accounts={likely} value={value} onChange={onChange} />}
    </div>
  );
}

function Found({ search, from, ...rest }: { search: string; from: string } & Omit<AccountsProps, "accounts">) {
  const t = useTranslations("access");
  const { data, failure } = useOwn(withQuery("/learners", { q: search, limit: "10" }), learnersResponseSchema);
  if (!data) return <p role="status">{t(failure ? "searchFailed" : "searching")}</p>;
  const accounts = data.items.filter(({ id }) => id !== from);
  return accounts.length > 0 ? <Accounts accounts={accounts} {...rest} /> : <p role="status">{t("noAccount")}</p>;
}

type AccountsProps = { accounts: readonly LearnerSummary[]; value: string; onChange: (id: string) => void };

function Accounts({ accounts, value, onChange }: AccountsProps) {
  const t = useTranslations("access");
  if (accounts.length === 0) return null;
  return <Select name="toLearnerId" label={t("toAccount")} placeholder={t("chooseAccount")} options={accounts.map(({ id, name, email }) => ({ id, label: `${name ?? t("noName")}, ${email}` }))} value={value || null} onChange={(id) => onChange(String(id))} />;
}

export function LeaveOut({ person, onPress }: { person: Person; onPress: () => void }) {
  const t = useTranslations("access");
  return (
    <Button variant="outline" aria-label={`${t("leaveOut")}: ${person.name}`} onPress={onPress}>
      {t("leaveOut")}
    </Button>
  );
}
