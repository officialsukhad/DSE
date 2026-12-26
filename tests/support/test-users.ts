import type { Permission } from "../../src/contracts/permissions";
import type { SignedInWorkspace } from "../../src/contracts/routes";
import type { Viewer } from "../../src/contracts/viewer";

/**
 * Who is proposed to hold each permission, as in docs/contracts/permissions.md.
 * For tests only. Nothing enforces it until S02 stores real grants.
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
  "article.edit": ["content"],
  "article.publish": ["content"],
  "faq.edit": ["content"],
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
  "setting.edit": ["admin"],
  "integration.manage": ["admin"],
  "migration.run": ["admin"],
};

export interface TestUser extends Viewer {
  /** `.invalid` addresses can never receive mail. */
  email: `${string}@example.invalid`;
}

function testUser(id: string, displayName: string | null, ...workspaces: SignedInWorkspace[]): TestUser {
  const granted = Object.entries(holders) as [Permission, SignedInWorkspace[]][];
  return {
    id: `test_${id}`,
    email: `${id}@example.invalid`,
    displayName,
    profileComplete: displayName !== null,
    workspaces,
    permissions: granted.filter(([, by]) => by.some((w) => workspaces.includes(w))).map(([name]) => name),
  };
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
  parent: testUser("parent", "Test Parent", "parent"),
  content: testUser("content", "Test Content", "content"),
  teachingAssistant: testUser("teaching-assistant", "Test Assistant", "teachingAssistant"),
  tutorAndParent: testUser("tutor-and-parent", "Test Tutor Parent", "tutor", "parent"),
  noWorkspace: testUser("no-workspace", "Test Nobody"),
  unfinishedProfile: testUser("unfinished-profile", null, "student"),
} satisfies Record<string, TestUser>;
