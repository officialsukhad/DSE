import type { Permission } from "../../src/contracts/permissions";
import type { SignedInWorkspace } from "../../src/contracts/routes";
import type { SignInStep, Viewer } from "../../src/contracts/viewer";

/**
 * Who holds each permission, as in docs/contracts/permissions.md.
 * Written out again here, so that a change to the server's own list fails a test until both agree.
 */
const holders: Record<Permission, SignedInWorkspace[]> = {
  "course.create": ["tutor"],
  "course.edit": ["tutor"],
  "course.submit": ["tutor"],
  "course.approve": ["admin"],
  "course.publish": ["admin"],
  "video.manage": ["tutor", "admin"],
  "bankQuestion.edit": ["tutor"],
  "bankQuestion.import": ["tutor"],
  "class.schedule": ["tutor"],
  "class.host": ["tutor"],
  "submission.mark": ["tutor", "teachingAssistant"],
  "grade.release": ["tutor"],
  "report.send": ["tutor"],
  "doubt.answer": ["tutor", "teachingAssistant"],
  "doubt.escalate": ["tutor", "teachingAssistant"],
  "attendance.record": ["teachingAssistant"],
  "resource.manage": ["teachingAssistant"],
  "announcement.send": ["tutor", "admin", "marketing"],
  "order.view": ["finance", "admin", "support"],
  "payment.view": ["finance", "admin"],
  "refund.approve": ["finance", "admin"],
  "subscription.manage": ["finance", "admin"],
  "dispute.manage": ["finance"],
  "settlement.manage": ["finance"],
  "earning.approve": ["finance"],
  "financeReport.view": ["finance"],
  "coupon.manage": ["marketing", "admin"],
  "campaign.manage": ["marketing", "admin"],
  "banner.manage": ["marketing", "admin", "content"],
  "ticket.view": ["support", "admin"],
  "ticket.reply": ["support", "admin"],
  "ticket.escalate": ["support", "admin"],
  "page.edit": ["content", "admin"],
  "page.publish": ["content", "admin"],
  "policy.publish": ["admin"],
  "article.edit": ["content", "admin"],
  "article.publish": ["content", "admin"],
  "faq.edit": ["content", "admin"],
  "media.manage": ["content"],
  "note.publish": ["content"],
  "batch.manage": ["content", "admin"],
  "review.moderate": ["content", "admin"],
  "learner.view": ["admin", "support"],
  "access.grant": ["admin"],
  "access.revoke": ["admin"],
  "role.grant": ["admin"],
  "audit.view": ["admin"],
  "analytics.view": ["admin", "marketing", "support"],
  "category.manage": ["admin"],
  "setting.edit": ["admin"],
  "integration.manage": ["admin"],
  "migration.run": ["admin"],
  "community.moderate": ["support", "admin"],
  "community.manage": ["admin"],
  "game.edit": ["tutor", "content"],
  "game.approve": ["content", "admin"],
  "referenceData.edit": ["content"],
  "referenceData.publish": ["admin"],
  "certificate.revoke": ["admin"],
  "aiDraft.create": ["tutor"],
  "feedback.answer": ["support", "content", "admin"],
  "dataRequest.manage": ["admin"],
};

export interface TestUser extends Viewer {
  /** `.invalid` addresses can never receive mail. */
  email: `${string}@example.invalid`;
}

/** Every step is done. */
function testUser(id: string, displayName: string, ...workspaces: SignedInWorkspace[]): TestUser {
  const granted = Object.entries(holders) as [Permission, SignedInWorkspace[]][];
  return {
    id: `test_${id}`,
    email: `${id}@example.invalid`,
    displayName,
    profileComplete: true,
    nextStep: null,
    workspaces,
    permissions: granted.filter(([, by]) => by.some((w) => workspaces.includes(w))).map(([name]) => name),
  };
}

/** Someone who still has a step to do, so nothing is open to them yet. */
function unfinishedUser(id: string, nextStep: SignInStep, profileComplete: boolean): TestUser {
  return { ...testUser(id, ""), displayName: null, nextStep, profileComplete };
}

/** Fictional people. Tests must not change them. */
export const testUsers = {
  student: testUser("student", "陳測試", "student"),
  /** Proves that one learner cannot see another's records. */
  otherStudent: testUser("other-student", "Test Student Two", "student"),
  tutor: testUser("tutor", "Test Tutor", "tutor"),
  admin: testUser("admin", "Test Admin", "admin"),
  finance: testUser("finance", "Test Finance", "finance"),
  marketing: testUser("marketing", "Test Marketing", "marketing"),
  support: testUser("support", "Test Support", "support"),
  content: testUser("content", "Test Content", "content"),
  teachingAssistant: testUser("teaching-assistant", "Test Assistant", "teachingAssistant"),
  tutorAndContent: testUser("tutor-and-content", "Test Tutor Editor", "tutor", "content"),
  noWorkspace: testUser("no-workspace", "Test Nobody"),
  /** A learner who has never given a name or phone. */
  unfinishedProfile: unfinishedUser("unfinished-profile", "confirmDetails", false),
  /** A member of staff whose password was accepted, and who has no second step yet. */
  staffWithoutSecondStep: unfinishedUser("staff-without-second-step", "setUpSecondStep", true),
} satisfies Record<string, TestUser>;
