/**
 * Who gets past the door of each request, by kind of person. Written down by hand from docs/contracts/, so that a request
 * that opens for someone new, or a new request that nobody thought about, fails a test. Someone who gets past the door may
 * still be refused: a record can belong to someone else, or the content of the request decides.
 */
export const whoMayAsk: readonly { readonly who: string; readonly addresses: readonly string[] }[] = [
  { who: "visitor student tutor admin finance marketing support content teachingAssistant", addresses: [
    "POST /account/confirm-password", "PUT /account/details", "POST /account/email", "POST /account/email/confirm", "PUT /account/parent-contact", "PUT /account/password", "POST /account/second-step",
    "POST /account/second-step/confirm", "POST /account/terms", "GET /articles", "GET /articles/[slug]", "POST /banner-events", "GET /banners", "GET /batches", "GET /catalogue/options",
    "GET /certificate-checks/[code]", "GET /courses", "GET /courses/[slug]", "GET /courses/[slug]/enrolment", "GET /courses/[slug]/related", "GET /faqs", "GET /health", "GET /offer-options", "GET /pages", "GET /pages/[key]",
    "GET /policy-changes", "GET /reviews", "GET /search", "GET /seller", "GET /simulated-videos/[id]", "GET /site-media/[id]/picture", "GET /site-menus", "GET /status", "GET /subjects", "GET /subscription-plans", "GET /support-options",
    "GET /tutors", "GET /viewer",
  ] },
  { who: "student tutor admin finance marketing support content teachingAssistant", addresses: [
    "GET /account", "GET /account/devices", "DELETE /account/devices/[id]", "POST /account/devices/sign-out-others", "PUT /account/marketing-consent", "GET /account/notification-preferences",
    "PUT /account/notification-preferences", "GET /account/preferences", "PUT /account/preferences", "GET /announcements/[id]", "GET /assistant-options", "PUT /community/blocks/[authorId]",
    "PUT /community/boards/[id]/membership", "POST /community/decisions/[id]/appeal", "DELETE /community/posts/[id]", "PUT /community/posts/[id]", "PUT /community/posts/[id]/helpful",
    "GET /community/posts/[id]/history", "POST /community/posts/[id]/reports", "PUT /community/profile", "POST /community/threads", "PUT /community/threads/[id]/answer", "PUT /community/threads/[id]/mine",
    "POST /community/threads/[id]/replies", "GET /data-requests", "POST /data-requests", "POST /data-requests/[id]/copy", "POST /data-requests/[id]/withdraw", "GET /exam-dates", "POST /exports",
    "GET /feedback", "POST /feedback", "POST /files", "GET /files/[id]", "PUT /files/[id]/bytes", "POST /files/[id]/complete", "GET /files/[id]/content", "GET /learning-options", "GET /notifications",
    "POST /notifications/read", "GET /receipts/[id]",
  ] },
  { who: "tutor admin support content", addresses: [
    "GET /managed-feedback", "POST /managed-feedback/[id]/answer",
  ] },
  { who: "admin marketing content", addresses: [
    "GET /managed-banners", "POST /managed-banners", "PUT /managed-banners/[id]", "GET /site-media",
  ] },
  { who: "admin marketing support", addresses: [
    "GET /analytics", "GET /support-report",
  ] },
  { who: "tutor admin content", addresses: [
    "GET /game-questions", "GET /game-questions/[id]",
  ] },
  { who: "tutor admin finance", addresses: [
    "GET /escalations", "POST /escalations/[id]/answer",
  ] },
  { who: "tutor admin marketing", addresses: [
    "GET /managed-announcements", "POST /managed-announcements", "PUT /managed-announcements/[id]", "POST /managed-announcements/[id]/actions",
  ] },
  { who: "admin content", addresses: [
    "GET /content-library", "POST /game-questions/decisions", "GET /game-sets", "GET /managed-exam-dates", "GET /managed-exam-dates/[id]", "POST /managed-exam-dates/[id]/actions", "GET /managed-jupas",
    "GET /managed-jupas/[id]", "POST /managed-jupas/[id]/actions", "POST /managed-jupas/[id]/check", "GET /managed-jupas/[id]/programmes", "GET /managed-menus", "PUT /managed-menus",
    "GET /site-content/[kind]", "POST /site-content/[kind]", "GET /site-content/[kind]/[id]", "POST /site-content/[kind]/[id]/actions", "PUT /site-content/[kind]/[id]/draft",
    "GET /site-content/[kind]/[id]/history", "PUT /site-content/[kind]/order", "POST /site-media", "PUT /site-media/[id]",
  ] },
  { who: "admin finance", addresses: [
    "GET /managed-groups", "POST /managed-groups", "POST /managed-groups/[id]/actions",
    "GET /managed-orders", "GET /managed-orders/[id]", "POST /managed-orders/[id]/resolve", "GET /managed-payments", "GET /managed-plans", "POST /managed-plans", "PUT /managed-plans/[id]",
    "GET /managed-refunds", "POST /managed-refunds", "GET /managed-refunds/[id]", "POST /managed-refunds/[id]/actions", "GET /managed-refunds/[id]/usage", "GET /managed-subscriptions", "GET /managed-tutors",
  ] },
  { who: "admin marketing", addresses: [
    "GET /campaigns", "POST /campaigns", "GET /campaigns/[id]", "PUT /campaigns/[id]", "POST /campaigns/[id]/actions", "GET /coupons", "POST /coupons", "PUT /coupons/[id]",
  ] },
  { who: "admin support", addresses: [
    "GET /learners", "GET /learners/[id]", "POST /learners/[id]/notes", "GET /managed-cases", "GET /managed-tickets", "GET /managed-tickets/[id]", "POST /managed-tickets/[id]/actions",
    "GET /managed-tickets/[id]/case", "POST /managed-tickets/[id]/case/actions", "POST /managed-tickets/[id]/messages", "POST /managed-tickets/[id]/parent-calls", "POST /managed-tickets/[id]/parent-contact",
    "GET /moderation-cases", "GET /moderation-cases/[id]", "POST /moderation-cases/[id]/actions", "POST /moderation-cases/[id]/author", "GET /reply-templates", "POST /reply-templates",
    "PUT /reply-templates/[id]", "GET /support-staff",
  ] },
  { who: "student tutor", addresses: [
    "GET /community/blocks", "GET /community/boards", "GET /community/decisions", "GET /community/profile", "GET /community/threads", "GET /community/threads/[id]", "GET /community/threads/[id]/replies",
  ] },
  { who: "tutor admin", addresses: [
    "GET /admin/subjects", "GET /managed-courses", "GET /managed-courses/[id]", "POST /managed-courses/[id]/actions", "PUT /managed-courses/[id]/draft", "GET /managed-courses/[id]/materials/[materialId]",
    "GET /managed-courses/[id]/preview", "GET /tutor-ratings", "GET /videos", "POST /videos", "GET /videos/[id]", "PUT /videos/[id]", "POST /videos/[id]/actions", "PUT /videos/[id]/bytes",
    "DELETE /videos/[id]/captions/[language]", "PUT /videos/[id]/captions/[language]", "POST /videos/[id]/preview", "POST /videos/[id]/upload",
  ] },
  { who: "tutor content", addresses: [
    "POST /game-questions", "PUT /game-questions/[id]/hint", "PUT /game-sets/[subject]/[day]",
  ] },
  { who: "", addresses: [
    "POST /jobs", "POST /payment-messages", "POST /video-messages",
  ] },
  { who: "admin", addresses: [
    "GET /launch", "PUT /launch/scope", "POST /launch/agreements", "POST /launch/stage", "POST /launch/pause", "GET /launch-checks", "PUT /launch-checks/[key]", "GET /launch-issues",
    "POST /launch-issues", "PUT /launch-issues/[id]", "GET /pilot-learners", "PUT /pilot-learners/[learnerId]", "DELETE /pilot-learners/[learnerId]", "GET /releases", "GET /releases/[id]",
    "POST /releases/[id]/reviews",
    "GET /site-health", "PUT /site-health/limits/[key]", "GET /alerts", "POST /alerts/[id]/actions", "POST /alerts/drill", "GET /alert-recipients", "PUT /alert-recipients", "GET /drills",
    "POST /drills",
    "PUT /migration-batches/[id]/comparison/problems/[problemId]", "GET /migration-batches/[id]/comparison", "POST /migration-batches/[id]/import", "POST /migration-batches/[id]/open",
    "GET /migration-batches/[id]/orders", "POST /migration-batches/[id]/pause", "POST /migration-batches/[id]/recheck", "GET /migration-batches/[id]/report", "POST /migration-batches/[id]/resume",
    "GET /migration-batches/[id]/reversal", "POST /migration-batches/[id]/reverse", "GET /migration-batches/[id]", "GET /migration-batches", "POST /migration-batches",
    "PUT /migration-orders/[id]/decision", "PUT /migration-products/[id]", "GET /migration-products", "PUT /migration/cutoff", "GET /migration",
    "POST /access-changes", "POST /access-changes/previews", "GET /admin/staff", "PUT /admin/staff/[id]/workspaces", "POST /admin/staff/invitations", "DELETE /admin/staff/invitations/[id]",
    "PUT /admin/subjects/[key]", "GET /audit-log", "GET /email-deliveries", "GET /enrolments", "GET /failed-emails", "POST /failed-emails/[id]/retry", "GET /featured-courses", "PUT /featured-courses",
    "GET /integrations", "POST /integrations/[key]/check", "POST /learners/[id]/actions", "GET /managed-ai", "PUT /managed-ai", "GET /managed-ai/reports", "POST /managed-ai/reports/[id]/done",
    "GET /managed-boards", "POST /managed-boards", "PUT /managed-boards/[id]", "GET /managed-certificates", "POST /managed-certificates/[id]/revoke", "POST /managed-courses/[id]/owner",
    "GET /managed-data-requests", "GET /managed-data-requests/[id]", "POST /managed-data-requests/[id]/actions", "GET /permission-table", "POST /policy-changes", "GET /retention", "POST /retention/[id]",
    "GET /site-settings", "PUT /site-settings", "GET /video-usage",
  ] },
  { who: "content", addresses: [
    "POST /managed-exam-dates", "PUT /managed-exam-dates/[id]", "POST /managed-jupas", "PUT /managed-jupas/[id]", "DELETE /managed-jupas/[id]/programmes/[code]", "PUT /managed-jupas/[id]/programmes/[code]",
  ] },
  { who: "finance", addresses: [
    "GET /compensation-rules", "POST /compensation-rules", "GET /disputes", "GET /disputes/[id]", "POST /disputes/[id]/evidence", "POST /disputes/[id]/notes", "GET /earnings", "POST /earnings/[id]/actions",
    "GET /finance-report", "GET /settlements", "POST /settlements", "GET /settlements/[id]", "POST /settlements/[id]/accept", "GET /settlements/[id]/problems", "PUT /settlements/[id]/problems/[problemId]",
  ] },
  { who: "student", addresses: [
    "POST /place-quotes", "GET /gifts", "POST /gifts", "POST /gifts/[id]/cancel", "GET /course-invitations", "POST /course-invitations/[id]/answer", "GET /course-groups", "POST /course-groups",
    "GET /course-groups/[id]", "GET /course-groups/[id]/members", "POST /course-groups/[id]/members", "POST /course-groups/[id]/members/[memberId]/remove",
    "POST /former-purchases/[id]/answer", "GET /former-purchases",
    "DELETE /account/parent-contact", "GET /achievements", "GET /ai-conversations", "POST /ai-conversations", "DELETE /ai-conversations/[id]", "GET /ai-conversations/[id]",
    "POST /ai-conversations/[id]/messages", "POST /ai-messages/[id]/flashcards", "PUT /ai-messages/[id]/rating", "GET /attempts", "POST /attempts", "GET /attempts/[id]", "PUT /attempts/[id]/answers/[partId]",
    "GET /attempts/[id]/result", "PUT /attempts/[id]/self-marks/[partId]", "POST /attempts/[id]/submit", "GET /cart", "DELETE /cart/coupon", "PUT /cart/coupon", "DELETE /cart/items/[id]",
    "PUT /cart/items/[id]", "GET /certificates", "POST /certificates", "POST /checkout", "GET /daily-game", "GET /documents", "GET /documents/[id]", "PUT /documents/[id]/place", "GET /flashcards",
    "POST /flashcards", "DELETE /flashcards/[id]", "PUT /flashcards/[id]", "POST /flashcards/[id]/ratings", "GET /game-attempts", "POST /game-attempts", "GET /game-attempts/[id]",
    "PUT /game-attempts/[id]/answers/[partId]", "POST /game-attempts/[id]/finish", "POST /game-attempts/[id]/questions/[questionId]/hint", "GET /game-attempts/[id]/result", "POST /help-chats/ticket",
    "POST /jupas/comparisons", "GET /jupas/plan", "PUT /jupas/plan", "GET /jupas/programmes", "GET /jupas/programmes/[code]", "GET /mistakes", "PUT /mistakes/[id]", "GET /my-courses",
    "GET /my-courses/[courseId]", "GET /my-courses/[courseId]/lessons/[lessonId]", "PUT /my-courses/[courseId]/lessons/[lessonId]/done", "POST /my-courses/[courseId]/lessons/[lessonId]/playback",
    "GET /note-folders", "DELETE /note-folders/[id]", "PUT /note-folders/[id]", "GET /notes", "POST /notes", "DELETE /notes/[id]", "GET /notes/[id]",
    "PUT /notes/[id]", "GET /orders", "GET /orders/[id]", "POST /orders/[id]/cancel", "POST /orders/[id]/pay", "GET /orders/[id]/refund-terms", "POST /orders/[id]/refunds",
    "POST /orders/[id]/refunds/[refundId]/withdraw", "GET /performance", "GET /performance/periods", "GET /performance/periods/[key]", "PUT /playbacks/[id]/progress", "GET /practice-topics", "GET /referral",
    "GET /revision-tasks", "POST /revision-tasks", "DELETE /revision-tasks/[id]", "PUT /revision-tasks/[id]", "GET /saved-courses", "GET /student-home", "GET /study-plan", "PUT /study-plan",
    "GET /study-plan/entries", "POST /study-plan/entries", "DELETE /study-plan/entries/[id]", "PUT /study-plan/entries/[id]", "POST /study-plan/proposals", "POST /study-plan/proposals/[id]/accept",
    "POST /study-sessions", "GET /subscriptions", "POST /subscriptions", "POST /subscriptions/[id]/cancel", "GET /tasks", "GET /tasks/[id]", "PUT /tasks/[id]/draft", "POST /tasks/[id]/submit",
    "PUT /tasks/[id]/versions/[number]/self-check", "GET /tests", "GET /tickets", "POST /tickets", "GET /tickets/[id]", "POST /tickets/[id]/close", "PUT /tickets/[id]/feedback", "POST /tickets/[id]/messages",
    "DELETE /waitlist/[id]", "PUT /waitlist/[id]", "GET /wishlist", "DELETE /wishlist/[id]", "PUT /wishlist/[id]", "GET /written-work", "GET /written-work/[id]",
  ] },
  { who: "tutor", addresses: [
    "GET /ai-drafts", "POST /ai-drafts", "DELETE /ai-drafts/[id]", "GET /ai-drafts/[id]", "POST /ai-drafts/[id]/keep", "GET /bank-questions", "POST /bank-questions", "GET /bank-questions/[id]",
    "PUT /bank-questions/[id]", "POST /bank-questions/[id]/actions", "POST /managed-courses", "POST /managed-courses/[id]/copies", "GET /managed-courses/[id]/materials",
    "GET /managed-courses/[id]/performance", "GET /managed-courses/[id]/students", "GET /managed-documents", "POST /managed-documents", "GET /managed-documents/[id]", "PUT /managed-documents/[id]",
    "POST /managed-documents/[id]/actions", "GET /managed-tasks", "POST /managed-tasks", "GET /managed-tasks/[id]", "PUT /managed-tasks/[id]", "POST /managed-tasks/[id]/actions", "GET /managed-tests",
    "POST /managed-tests", "GET /managed-tests/[id]", "PUT /managed-tests/[id]", "POST /managed-tests/[id]/actions", "GET /my-earnings", "GET /question-imports", "POST /question-imports",
    "GET /question-imports/[id]", "POST /question-imports/[id]/commit", "POST /question-imports/[id]/reverse",
  ] },
];
