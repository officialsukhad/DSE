import "server-only";
import { permissions, type Permission } from "../../contracts/permissions";
import type { SignedInWorkspace } from "../../contracts/routes";
import type { StaffWorkspace } from "../../contracts/staff";

/**
 * What each kind of staff may do, as in docs/contracts/permissions.md. Changing it takes a reviewed pull request.
 * A permission is not enough by itself: a request about one record also checks that record.
 */
const holders: Record<Permission, readonly StaffWorkspace[]> = {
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

/** For the page that shows who may do what. */
export const holdersOf = (permission: Permission): readonly StaffWorkspace[] => holders[permission];

/** Everything that someone with these workspaces may do. A student needs none of it. */
export function permissionsOf(workspaces: readonly SignedInWorkspace[]): Permission[] {
  return permissions.filter((permission) => holders[permission].some((holder) => workspaces.includes(holder)));
}
