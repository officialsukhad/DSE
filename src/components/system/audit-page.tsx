"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { auditResponseSchema, type AuditEntry } from "../../contracts/operations";
import { destinationPath } from "../../contracts/routes";
import { staffResponseSchema } from "../../contracts/staff";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Section } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { ExportForm } from "../operations/export-form";
import { NeedsPermission } from "../publishing/staff-frame";
import { useAll } from "../publishing/use-all";
import table from "../learning/table.module.css";

/** P30a. Who changed what, and why. It is only ever read. */
export function AuditPage() {
  return (
    <NeedsPermission anyOf={["audit.view"]}>
      <Audit />
    </NeedsPermission>
  );
}

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function Audit() {
  const t = useTranslations("audit");
  const all = useTranslations();
  const locale = useLocale();
  const params = useSearchParams();
  const staff = useAll("/admin/staff", staffResponseSchema);
  const about = params.get("about") ?? "";
  const people = (staff.items ?? []).flatMap((one) => (one.kind === "member" ? [{ id: one.id, label: one.displayName ?? one.email }] : []));
  return (
    <PageFrame title={t("title")} intro={t("intro")} isWide>
      {uuid.test(about) && (
        <p>
          <Link href={destinationPath(locale, "admin", "auditLogs")}>{t("everything")}</Link>
        </p>
      )}
      <StaffList
        key={about}
        path={withQuery("/audit-log", { aboutId: uuid.test(about) ? about : undefined })}
        reply={auditResponseSchema}
        label={t("title")}
        empty={t("none")}
        hasDays
        choices={[
          { key: "who", label: t("who"), options: people, asks: (actorId) => ({ actorId }) },
          { key: "action", label: t("action"), options: knownActions.map((id) => ({ id, label: t(`actions.${id}`) })) },
        ]}
      >
        {(entry) => <Entry key={entry.id} entry={entry} />}
      </StaffList>
      <Section title={all("exports.title")}>
        <ExportForm kinds={["auditLog"]} />
      </Section>
    </PageFrame>
  );
}

/** The ones that the page has words for. Any other is shown as the server names it. */
const knownActions = [
  "staff.invited",
  "staff.granted",
  "staff.changed",
  "staff.joined",
  "staff.invitationWithdrawn",
  "staff.secondStepReset",
  "account.emailChanged",
  "account.nameChanged",
  "account.phoneChanged",
  "account.passwordChanged",
  "account.recovered",
  "account.secondStepSet",
  "account.parentContactSaved",
  "account.parentContactRemoved",
  "subject.changed",
  "content.ordered",
  "commerce.couponCreated",
  "commerce.couponChanged",
  "commerce.jobRetried",
] as const;

function Entry({ entry: { at, actor, action, about, reason, requestId, changes } }: { entry: AuditEntry }) {
  const t = useTranslations("audit");
  const locale = useLocale();
  const known = knownActions.find((one) => one === action);
  return (
    <li className={commerce.item}>
      <p>
        <strong>{known ? t(`actions.${known}`) : action}</strong>
        {about && <> · {about.label ?? t("noName")}</>}
      </p>
      <p className={commerce.note}>{t("byAt", { name: actor ? (actor.name ?? t("noName")) : t("system"), time: shownMoment(locale, at) })}</p>
      {reason && <p className={commerce.words}>{t("reason", { reason })}</p>}
      {(changes.length > 0 || about || requestId) && (
        <details className={commerce.fold}>
          <summary>{t("details")}</summary>
          {changes.length > 0 && (
            <div className={table.scroll} tabIndex={0} role="group" aria-label={t("changes")}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th scope="col">{t("field")}</th>
                    <th scope="col">{t("before")}</th>
                    <th scope="col">{t("after")}</th>
                  </tr>
                </thead>
                <tbody>
                  {changes.map(({ field, before, after }) => (
                    <tr key={field}>
                      <th scope="row">{field}</th>
                      <td>{before ?? t("nothing")}</td>
                      <td>{after ?? t("nothing")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {about && uuid.test(about.id) && (
            <p>
              <Link href={`?about=${about.id}`}>{t("allAbout")}</Link>
            </p>
          )}
          {requestId && <p className={commerce.note}>{t("request", { id: requestId })}</p>}
        </details>
      )}
    </li>
  );
}
