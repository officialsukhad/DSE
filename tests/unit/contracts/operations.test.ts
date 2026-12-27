import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as assistant from "../../../src/contracts/assistant";
import * as campaigns from "../../../src/contracts/campaigns";
import * as certificates from "../../../src/contracts/certificates";
import { notificationSchema } from "../../../src/contracts/commerce";
import * as community from "../../../src/contracts/community";
import * as game from "../../../src/contracts/daily-game";
import * as finance from "../../../src/contracts/finance";
import * as jupas from "../../../src/contracts/jupas";
import * as operations from "../../../src/contracts/operations";
import * as performance from "../../../src/contracts/performance";
import * as planner from "../../../src/contracts/planner";
import * as requests from "../../../src/contracts/requests";
import * as desk from "../../../src/contracts/support-desk";
import { exampleQuestion } from "../../support/learning-examples";
import * as examples from "../../support/operations-examples";

const { operationsIds: ids } = examples;
const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) => schema.safeParse(value).success;

describe("the shared examples of S08 to S13", () => {
  const replies = [
    [planner.studyPlanSchema, examples.examplePlan],
    [planner.planEntriesResponseSchema, examples.exampleEntries],
    [planner.planProposalSchema, examples.exampleProposal],
    [planner.examDatesResponseSchema, examples.exampleExamDates],
    [planner.examReleaseSchema, examples.exampleExamRelease],
    [performance.performanceSchema, examples.examplePerformance],
    [performance.periodSchema, examples.examplePeriod],
    [performance.courseStudentSchema, examples.exampleCourseStudent],
    [performance.coursePerformanceSchema, examples.exampleCoursePerformance],
    [jupas.managedProgrammeSchema, examples.exampleProgramme],
    [jupas.jupasPlanSchema, examples.exampleJupasPlan],
    [jupas.comparisonSchema, examples.exampleComparison],
    [jupas.jupasReleaseSchema, examples.exampleJupasRelease],
    [certificates.certificateSchema, examples.exampleCertificate],
    [certificates.certificateCheckSchema, examples.exampleCertificateCheck],
    [certificates.managedCertificateSchema, examples.exampleManagedCertificate],
    [certificates.achievementsResponseSchema, examples.exampleAchievements],
    [community.communityProfileSchema, examples.exampleProfile],
    [community.boardSchema, examples.exampleBoard],
    [community.threadSummarySchema, examples.exampleThreadSummary],
    [community.threadSchema, examples.exampleThread],
    [community.postSchema, examples.exampleRemovedReply],
    [community.decisionSchema, examples.exampleDecision],
    [community.moderationCaseSchema, examples.exampleModerationCase],
    [community.managedBoardSchema, examples.exampleManagedBoard],
    [desk.supportOptionsSchema, examples.exampleSupportOptions],
    [desk.ticketCaseSchema, examples.exampleCase],
    [desk.escalationSchema, examples.exampleEscalation],
    [desk.replyTemplateSchema, examples.exampleTemplate],
    [desk.supportReportSchema, examples.exampleSupportReport],
    [game.dailyGameSchema, examples.exampleDailyGame],
    [game.gameAttemptSchema, examples.exampleGame],
    [game.gameResultSchema, examples.exampleGameResult],
    [game.gameQuestionSchema, examples.exampleGameQuestion],
    [game.gameQuestionContentSchema, { content: exampleQuestion.content }],
    [game.gameSetSchema, examples.exampleGameSet],
    [assistant.assistantOptionsSchema, examples.exampleAssistantOptions],
    [assistant.conversationSchema, examples.exampleConversation],
    [assistant.aiDraftSchema, examples.exampleAiDraft],
    [assistant.managedAiSchema, examples.exampleManagedAi],
    [operations.learnerSchema, examples.exampleLearner],
    [operations.enrolmentSchema, examples.exampleEnrolment],
    [operations.accessPreviewSchema, examples.exampleAccessPreview],
    [operations.libraryItemSchema, examples.exampleLibraryItem],
    [operations.videoUsageSchema, examples.exampleVideoUsage],
    [operations.siteMediaSchema, examples.exampleSiteMedia],
    [operations.siteMenusSchema, examples.exampleMenus],
    [operations.auditEntrySchema, examples.exampleAuditEntry],
    [operations.siteSettingsSchema, examples.exampleSettings],
    [operations.integrationSchema, examples.exampleIntegration],
    [operations.statusSchema, examples.exampleStatus],
    [operations.analyticsSchema, examples.exampleAnalytics],
    [campaigns.campaignSchema, examples.exampleCampaign],
    [campaigns.managedBannerSchema, examples.exampleManagedBanner],
    [campaigns.bannerSchema, examples.exampleBanner],
    [campaigns.managedAnnouncementSchema, examples.exampleAnnouncement],
    [finance.settlementSchema, examples.exampleSettlement],
    [finance.settlementProblemSchema, examples.exampleProblem],
    [finance.disputeSchema, examples.exampleDispute],
    [finance.compensationRuleSchema, examples.exampleRule],
    [finance.earningSchema, examples.exampleEarning],
    [finance.financeReportSchema, examples.exampleFinanceReport],
    [finance.subscriptionPlanSchema, examples.exampleSubscriptionPlan],
    [finance.subscriptionSchema, examples.exampleSubscription],
    [finance.referralSchema, examples.exampleReferral],
    [requests.preferencesSchema, examples.examplePreferences],
    [requests.notificationPreferencesSchema, examples.exampleNotificationPreferences],
    [requests.dataRequestSchema, examples.exampleDataRequest],
    [requests.managedDataRequestSchema, examples.exampleManagedDataRequest],
    [requests.retentionItemSchema, examples.exampleRetention],
    [requests.feedbackSchema, examples.exampleFeedback],
    [requests.managedFeedbackSchema, examples.exampleManagedFeedback],
  ] as const;

  it.each(replies.map(([schema, example], i) => ({ i, schema, example })))("example $i is a valid reply, and is not changed by checking it", ({ schema, example }) => {
    expect(schema.parse(example)).toEqual(example);
  });

  it("count a JUPAS score as the rule says", () => {
    const { score } = examples.exampleComparison.items[0]!;
    // Weights are hundredths, so the sum of points times weight is in ten-thousandths.
    expect(score!.counted.reduce((sum, { points, weight }) => sum + points * weight, 0) / 100).toBe(score!.total);
  });
});

describe("the money of a report", () => {
  it("adds up to what stays, so that no line of the ledger is left out", () => {
    const { total } = examples.exampleFinanceReport;
    const ledger = total.salesCents - total.discountCents - total.refundedCents - total.disputedCents + total.otherCents;
    expect(ledger - (total.feesCents ?? 0)).toBe(total.netCents);
  });
});

describe("what the formats refuse", () => {
  it("anything extra, so no answer or private field can slip into a reply", () => {
    expect(accepts(game.gameAttemptSchema, { ...examples.exampleGame, correctIds: [] })).toBe(false);
    expect(accepts(community.postSchema, { ...examples.examplePost, email: "student@example.test" })).toBe(false);
    expect(accepts(desk.escalationSchema, { ...examples.exampleEscalation, messages: [] })).toBe(false);
    expect(accepts(assistant.conversationSchema, { ...examples.exampleConversation, prompt: "" })).toBe(false);
  });

  it("a game of any size but 5 or 6", () => {
    const { questions } = examples.exampleGame;
    const sized = (size: number) => ({ ...examples.exampleGame, questions: Array.from({ length: size }, (_, i) => questions[i % questions.length]) });
    expect([4, 5, 6, 7].map((size) => accepts(game.gameAttemptSchema, sized(size)))).toEqual([false, true, true, false]);
  });

  it("a limit without days, days without a limit, and a decision without a reason", () => {
    const decide = (action: string, reason: string | null, days: number | null) =>
      accepts(community.moderationActionRequestSchema, { action, version: 1, reason, note: "Example", days });
    expect(decide("limit", "spam", 7)).toBe(true);
    expect(decide("limit", "spam", null)).toBe(false);
    expect(decide("hide", "spam", 7)).toBe(false);
    expect(decide("hide", null, null)).toBe(false);
    expect(decide("dismiss", null, null)).toBe(true);
  });

  it("a rating without stars, and stars without a rating", () => {
    const send = (kind: string, stars: number | null) => accepts(requests.sendFeedbackRequestSchema, { id: ids.feedback, kind, about: { kind: "none" }, message: "Example", stars });
    expect([send("tutorRating", 4), send("tutorRating", null), send("suggestion", 4), send("suggestion", null)]).toEqual([true, false, false, true]);
  });

  it("turning off marketing through the other preferences, which would leave the consent as it was", () => {
    const save = (group: string) => accepts(requests.saveNotificationPreferencesRequestSchema, { version: 0, groups: [{ group, onSite: false, byEmail: false }], quiet: null });
    expect([save("community"), save("marketing")]).toEqual([true, false]);
  });

  it("a subscription without agreeing that it renews", () => {
    const start = (agreesToRenewal: boolean) => accepts(finance.startSubscriptionRequestSchema, { planId: ids.plan, version: 1, agreesToRenewal });
    expect([start(true), start(false)]).toEqual([true, false]);
  });

  it("a source without https, and a week of eight days", () => {
    const { source } = examples.exampleExamDates;
    expect(accepts(planner.officialSourceSchema, { ...source!, url: "http://example.test" })).toBe(false);
    const { settings } = examples.examplePlan;
    expect(accepts(planner.planSettingsSchema, { ...settings!, weekdayMinutes: Array(8).fill(60) })).toBe(false);
  });

  it("a level for Applied Learning, which has a scale of its own", () => {
    const grade = (subject: string, level: string | null, name: string | null) => accepts(jupas.gradeSchema, { subject, level, name });
    expect([grade("appliedLearning", null, "Example"), grade("appliedLearning", "4", "Example"), grade("biology", null, null), grade("biology", "4", null)]).toEqual([true, false, false, true]);
  });

  it("a bulk change of more people than can be previewed", () => {
    const change = { change: "end", courseId: ids.plan };
    const learnerIds = Array.from({ length: operations.maximumBulk + 1 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    expect(accepts(operations.accessPreviewRequestSchema, { learnerIds, change })).toBe(false);
    expect(accepts(operations.accessPreviewRequestSchema, { learnerIds: learnerIds.slice(1), change })).toBe(true);
  });
});

describe("the new notifications", () => {
  it.each([
    { kind: "planToday", day: "2027-01-05" },
    { kind: "certificateReady", certificateId: ids.certificate, title: "Example" },
    { kind: "threadReply", threadId: ids.thread, title: "Example" },
    { kind: "postDecided", decisionId: ids.decision },
    { kind: "announcement", announcementId: ids.announcement, title: "Example" },
    { kind: "policyChange", policy: "terms", startsOn: "2027-01-19" },
    { kind: "dataRequestAnswered", requestId: ids.dataRequest },
    { kind: "feedbackAnswered", feedbackId: ids.feedback },
    { kind: "accessChanged", change: "extended", title: "Example" },
  ])("has $kind", (notice) => {
    expect(accepts(notificationSchema, { id: ids.entry, at: "2027-01-05T02:00:00.000Z", isRead: false, notice })).toBe(true);
  });
});

describe("the agreement", () => {
  const agreement = readFileSync(join(process.cwd(), "docs/contracts/s08-s13-operations.md"), "utf8");
  const files = ["planner", "performance", "jupas", "certificates", "community", "support-desk", "daily-game", "assistant", "operations", "campaigns", "finance", "requests"];

  it("names each new file of formats, and each is there", () => {
    const present = readdirSync(join(process.cwd(), "src/contracts"));
    expect(files.filter((file) => !present.includes(`${file}.ts`) || !agreement.includes(`\`${file}.ts\``))).toEqual([]);
  });

  it("lists every request that the formats mention", () => {
    const listed = agreement.replaceAll(/\{\w+\}/g, "{}");
    const mentioned = files.flatMap((file) => [
      ...readFileSync(join(process.cwd(), `src/contracts/${file}.ts`), "utf8").matchAll(/`(?:(?:GET|POST|PUT|DELETE) )(\/[^`?]+)/g),
    ].map((match) => match[1]!.replaceAll(/\{\w+\}/g, "{}")));
    expect([...new Set(mentioned)].filter((path) => !listed.includes(path))).toEqual([]);
  });
});
