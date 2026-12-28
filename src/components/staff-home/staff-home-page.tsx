"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import { managedOrdersResponseSchema, managedRefundsResponseSchema } from "../../contracts/commerce-staff";
import { campaignsResponseSchema } from "../../contracts/campaigns";
import { moderationCasesResponseSchema } from "../../contracts/community";
import { disputesResponseSchema } from "../../contracts/finance";
import { alertsResponseSchema } from "../../contracts/monitoring";
import { managedCoursesResponseSchema } from "../../contracts/publishing";
import { managedDataRequestsResponseSchema, managedFeedbackResponseSchema } from "../../contracts/requests";
import { destinationPath, linkedPagePath, type SignedInWorkspace } from "../../contracts/routes";
import { casesOverviewResponseSchema, escalationsResponseSchema } from "../../contracts/support-desk";
import { shownDay, shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { PageFrame, Section } from "../commerce/parts";
import { AreaFigures } from "../figures/analytics-page";
import { hongKongToday } from "../learning/time";
import { addDays } from "../planning/days";
import { shownIn } from "../publishing/form-values";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { WaitingList } from "./waiting";

type StaffWorkspace = Exclude<SignedInWorkspace, "student">;

/** The first page of a staff workspace: what waits for this person, and the figures they may see. */
export function StaffHomePage({ workspace }: { workspace: StaffWorkspace }) {
  const all = useTranslations();
  const t = useTranslations("staffHome");
  if (!useWorkspaceViewer()) return null;
  return (
    <PageFrame title={all(`workspace.${workspace}`)} intro={t(`intro.${workspace}`)} isWide>
      {homes[workspace]?.()}
    </PageFrame>
  );
}

const homes: Record<StaffWorkspace, (() => ReactNode) | null> = {
  tutor: () => <TutorHome />,
  admin: () => <AdminHome />,
  finance: () => <FinanceHome />,
  marketing: () => <MarketingHome />,
  support: () => <SupportHome />,
  content: () => <ContentHome />,
  // Help for tutors is off, so nothing can wait here.
  teachingAssistant: null,
};

function TutorHome() {
  const t = useTranslations("staffHome");
  const locale = useLocale();
  const courses = (working: "returned" | "draft") => (
    <WaitingList
      title={t(`courses.${working}`)}
      permission="course.edit"
      path="/managed-courses"
      query={{ view: "own", working }}
      reply={managedCoursesResponseSchema}
      listHref={destinationPath(locale, "tutor", "courseBuilder")}
      item={({ id, title }) => ({ id, name: shownIn(locale, title) || t("noTitle"), href: linkedPagePath(locale, "courseEditor", { courseId: id }) })}
    />
  );
  return (
    <>
      {courses("returned")}
      {courses("draft")}
      <Questions workspace="tutor" />
      <OpenFeedback workspace="tutor" />
    </>
  );
}

function AdminHome() {
  const t = useTranslations("staffHome");
  const requests = useTranslations("dataRequests");
  const health = useTranslations("siteHealth");
  const locale = useLocale();
  return (
    <>
      <WaitingList
        title={health("alerts")}
        permission="integration.manage"
        path="/alerts"
        query={{ state: "open" }}
        reply={alertsResponseSchema}
        listHref={destinationPath(locale, "admin", "siteHealth")}
        item={({ id, measure, isDrill, startedAt }) => ({ id, name: `${isDrill ? `${health("isDrill")}: ` : ""}${health(`measures.${measure}`)}`, note: shownMoment(locale, startedAt) })}
      />
      <LastDays area="overview" workspace="admin" />
      <WaitingList
        title={t("courses.inReview")}
        permission="course.approve"
        path="/managed-courses"
        query={{ view: "all", working: "inReview" }}
        reply={managedCoursesResponseSchema}
        listHref={destinationPath(locale, "admin", "courseApprovals")}
        item={({ id, title, ownerName }) => ({ id, name: shownIn(locale, title) || t("noTitle"), note: ownerName, href: linkedPagePath(locale, "courseReview", { courseId: id }) })}
      />
      <WaitingList
        title={t("dataRequests")}
        permission="dataRequest.manage"
        path="/managed-data-requests"
        query={{ state: "open" }}
        reply={managedDataRequestsResponseSchema}
        listHref={destinationPath(locale, "admin", "dataRequests")}
        item={({ id, kind, number }) => ({ id, name: `${requests(`kinds.${kind}`)} · ${number}`, href: linkedPagePath(locale, "adminDataRequest", { requestId: id }) })}
      />
      <Questions workspace="admin" />
      <Refunds workspace="admin" />
    </>
  );
}

function FinanceHome() {
  const t = useTranslations("staffHome");
  const locale = useLocale();
  return (
    <>
      <WaitingList
        title={t("disputes")}
        permission="dispute.manage"
        path="/disputes"
        query={{ state: "open" }}
        reply={disputesResponseSchema}
        listHref={destinationPath(locale, "finance", "disputes")}
        item={({ id, order, amountCents, answerBy }) => ({
          id,
          name: order.number,
          note: [shownCents(locale, amountCents), answerBy && t("answerBy", { time: shownMoment(locale, answerBy) })].filter(Boolean).join(" · "),
          href: linkedPagePath(locale, "dispute", { disputeId: id }),
        })}
      />
      <Refunds workspace="finance" />
      <WaitingList
        title={t("payments")}
        permission="payment.view"
        path="/managed-orders"
        query={{ needsReview: "true" }}
        reply={managedOrdersResponseSchema}
        listHref={destinationPath(locale, "finance", "orders")}
        item={({ id, number, totalCents }) => ({ id, name: number, note: shownCents(locale, totalCents), href: linkedPagePath(locale, "financeOrder", { orderId: id }) })}
      />
      <Questions workspace="finance" />
    </>
  );
}

function MarketingHome() {
  const t = useTranslations("staffHome");
  const locale = useLocale();
  return (
    <>
      <LastDays area="marketing" workspace="marketing" />
      <WaitingList
        title={t("campaigns")}
        permission="campaign.manage"
        path="/campaigns"
        query={{ state: "running" }}
        reply={campaignsResponseSchema}
        listHref={destinationPath(locale, "marketing", "campaigns")}
        item={({ id, name, endsAt }) => ({ id, name, note: endsAt && t("until", { day: shownDay(locale, endsAt) }), href: linkedPagePath(locale, "marketingCampaign", { campaignId: id }) })}
      />
    </>
  );
}

function SupportHome() {
  const t = useTranslations("staffHome");
  const all = useTranslations();
  const locale = useLocale();
  const tickets = (key: "late" | "tickets", query: Record<string, string>) => (
    <WaitingList
      title={t(key)}
      permission="ticket.view"
      path="/managed-cases"
      query={query}
      reply={casesOverviewResponseSchema}
      listHref={destinationPath(locale, "support", "supportTickets")}
      item={({ ticketId, subject, queue }) => ({ id: ticketId, name: subject, note: all(`supportDesk.queues.${queue}`), href: linkedPagePath(locale, "supportTicket", { ticketId }) })}
    />
  );
  return (
    <>
      <LastDays area="support" workspace="support" />
      {tickets("late", { isLate: "true" })}
      {tickets("tickets", {})}
      <WaitingList
        title={t("moderation")}
        permission="community.moderate"
        path="/moderation-cases"
        reply={moderationCasesResponseSchema}
        listHref={destinationPath(locale, "support", "moderation")}
        item={({ id, threadTitle, createdAt }) => ({ id, name: threadTitle, note: shownMoment(locale, createdAt), href: linkedPagePath(locale, "supportModerationCase", { caseId: id }) })}
      />
      <OpenFeedback workspace="support" />
    </>
  );
}

function ContentHome() {
  const t = useTranslations("staffHome");
  const all = useTranslations();
  const locale = useLocale();
  const links = ["website", "insights", "faqs", "digitalNotes", "review"] as const;
  return (
    <>
      <OpenFeedback workspace="content" />
      <Section title={t("goOn")}>
        <ul className={commerce.list}>
          {links.map((key) => (
            <li key={key}>
              <Link href={destinationPath(locale, "content", key)}>{all(`staffHome.open.${key}`)}</Link>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

/** The last 28 days, as on the page of analytics, which has the rest. */
function LastDays({ area, workspace }: { area: "overview" | "marketing" | "support"; workspace: "admin" | "marketing" | "support" }) {
  const t = useTranslations("staffHome");
  const locale = useLocale();
  const viewer = useWorkspaceViewer();
  const today = hongKongToday();
  if (!viewer?.permissions.includes("analytics.view")) return null;
  return (
    <Section title={t("figures")}>
      <AreaFigures area={area} from={addDays(today, -27)} to={today} />
      <p>
        <Link href={destinationPath(locale, workspace, "analytics")}>{t("allFigures")}</Link>
      </p>
    </Section>
  );
}

function Questions({ workspace }: { workspace: "tutor" | "finance" | "admin" }) {
  const t = useTranslations("staffHome");
  const locale = useLocale();
  return (
    <WaitingList
      title={t("questions")}
      path="/escalations"
      query={{ state: "waiting" }}
      reply={escalationsResponseSchema}
      listHref={destinationPath(locale, workspace, "escalations")}
      item={({ id, question, askedAt }) => ({ id, name: question, note: shownMoment(locale, askedAt) })}
    />
  );
}

function OpenFeedback({ workspace }: { workspace: "tutor" | "support" | "content" }) {
  const t = useTranslations("staffHome");
  const all = useTranslations("feedback");
  const locale = useLocale();
  return (
    <WaitingList
      title={t("feedback")}
      // A tutor has the mistakes of their own courses without that right.
      {...(workspace !== "tutor" && { permission: "feedback.answer" as const })}
      path="/managed-feedback"
      query={{ locale, state: "open" }}
      reply={managedFeedbackResponseSchema}
      listHref={destinationPath(locale, workspace, "feedback")}
      item={({ id, kind, title, message, at }) => ({ id, name: message ?? title ?? all(`kinds.${kind}`), note: `${all(`kinds.${kind}`)}, ${shownMoment(locale, at)}` })}
    />
  );
}

function Refunds({ workspace }: { workspace: "finance" | "admin" }) {
  const t = useTranslations("staffHome");
  const locale = useLocale();
  return (
    <WaitingList
      title={t("refunds")}
      permission="refund.approve"
      path="/managed-refunds"
      query={{ state: workspace === "finance" ? "requested" : "awaitingSecond" }}
      reply={managedRefundsResponseSchema}
      listHref={destinationPath(locale, workspace, "refunds")}
      item={({ id, order, studentName }) => ({ id, name: order.number, note: studentName, href: linkedPagePath(locale, workspace === "finance" ? "financeRefund" : "adminRefund", { refundId: id }) })}
    />
  );
}
