import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { vi } from "vitest";
import type { registerRequestSchema } from "../../src/contracts/auth";
import { codeChallengeSchema } from "../../src/contracts/identity";
import { viewerResponseSchema, type Viewer } from "../../src/contracts/viewer";
import { withClient } from "../../scripts/db/bootstrap";
import { migrate } from "../../scripts/db/migrate";
import { readSimulatedMessages, waitForCode } from "../support/simulated-messages";
import { createTestDatabase, type TestDatabase } from "./test-database";
import type { z } from "zod";

export const origin = "http://localhost:3000";
export const password = "made-up test password 7";
/** What the server logged, one line each. */
export const logLines: string[] = [];

const routes = {
  "GET /viewer": () => import("../../src/app/api/v1/viewer/route"),
  "GET /auth/availability": () => import("../../src/app/api/v1/auth/availability/route"),
  "POST /auth/register": () => import("../../src/app/api/v1/auth/register/route"),
  "POST /auth/register/confirm": () => import("../../src/app/api/v1/auth/register/confirm/route"),
  "POST /auth/register/resend": () => import("../../src/app/api/v1/auth/register/resend/route"),
  "POST /auth/sign-in": () => import("../../src/app/api/v1/auth/sign-in/route"),
  "POST /auth/sign-out": () => import("../../src/app/api/v1/auth/sign-out/route"),
  "POST /auth/email-code": () => import("../../src/app/api/v1/auth/email-code/route"),
  "POST /auth/email-code/confirm": () => import("../../src/app/api/v1/auth/email-code/confirm/route"),
  "POST /account/terms": () => import("../../src/app/api/v1/account/terms/route"),
  "PUT /account/details": () => import("../../src/app/api/v1/account/details/route"),
  "POST /auth/second-step": () => import("../../src/app/api/v1/auth/second-step/route"),
  "POST /auth/recovery": () => import("../../src/app/api/v1/auth/recovery/route"),
  "POST /auth/recovery/confirm": () => import("../../src/app/api/v1/auth/recovery/confirm/route"),
  "GET /account": () => import("../../src/app/api/v1/account/route"),
  "PUT /account/marketing-consent": () => import("../../src/app/api/v1/account/marketing-consent/route"),
  "PUT /account/parent-contact": () => import("../../src/app/api/v1/account/parent-contact/route"),
  "DELETE /account/parent-contact": () => import("../../src/app/api/v1/account/parent-contact/route"),
  "POST /account/confirm-password": () => import("../../src/app/api/v1/account/confirm-password/route"),
  "PUT /account/password": () => import("../../src/app/api/v1/account/password/route"),
  "POST /account/email": () => import("../../src/app/api/v1/account/email/route"),
  "POST /account/email/confirm": () => import("../../src/app/api/v1/account/email/confirm/route"),
  "POST /account/second-step": () => import("../../src/app/api/v1/account/second-step/route"),
  "POST /account/second-step/confirm": () => import("../../src/app/api/v1/account/second-step/confirm/route"),
  "GET /account/devices": () => import("../../src/app/api/v1/account/devices/route"),
  "DELETE /account/devices/[id]": () => import("../../src/app/api/v1/account/devices/[id]/route"),
  "POST /account/devices/sign-out-others": () => import("../../src/app/api/v1/account/devices/sign-out-others/route"),
  "GET /admin/staff": () => import("../../src/app/api/v1/admin/staff/route"),
  "POST /admin/staff/invitations": () => import("../../src/app/api/v1/admin/staff/invitations/route"),
  "DELETE /admin/staff/invitations/[id]": () => import("../../src/app/api/v1/admin/staff/invitations/[id]/route"),
  "PUT /admin/staff/[id]/workspaces": () => import("../../src/app/api/v1/admin/staff/[id]/workspaces/route"),
  "GET /managed-courses": () => import("../../src/app/api/v1/managed-courses/route"),
  "POST /managed-courses": () => import("../../src/app/api/v1/managed-courses/route"),
  "GET /managed-courses/[id]": () => import("../../src/app/api/v1/managed-courses/[id]/route"),
  "PUT /managed-courses/[id]/draft": () => import("../../src/app/api/v1/managed-courses/[id]/draft/route"),
  "GET /managed-courses/[id]/preview": () => import("../../src/app/api/v1/managed-courses/[id]/preview/route"),
  "POST /managed-courses/[id]/actions": () => import("../../src/app/api/v1/managed-courses/[id]/actions/route"),
  "GET /admin/subjects": () => import("../../src/app/api/v1/admin/subjects/route"),
  "PUT /admin/subjects/[key]": () => import("../../src/app/api/v1/admin/subjects/[key]/route"),
  "GET /site-content/[kind]": () => import("../../src/app/api/v1/site-content/[kind]/route"),
  "POST /site-content/[kind]": () => import("../../src/app/api/v1/site-content/[kind]/route"),
  "GET /site-content/[kind]/[id]": () => import("../../src/app/api/v1/site-content/[kind]/[id]/route"),
  "PUT /site-content/[kind]/[id]/draft": () => import("../../src/app/api/v1/site-content/[kind]/[id]/draft/route"),
  "POST /site-content/[kind]/[id]/actions": () => import("../../src/app/api/v1/site-content/[kind]/[id]/actions/route"),
  "GET /site-content/[kind]/[id]/history": () => import("../../src/app/api/v1/site-content/[kind]/[id]/history/route"),
  "PUT /site-content/[kind]/order": () => import("../../src/app/api/v1/site-content/[kind]/order/route"),
  "GET /subjects": () => import("../../src/app/api/v1/subjects/route"),
  "GET /catalogue/options": () => import("../../src/app/api/v1/catalogue/options/route"),
  "GET /courses": () => import("../../src/app/api/v1/courses/route"),
  "GET /courses/[slug]": () => import("../../src/app/api/v1/courses/[slug]/route"),
  "GET /courses/[slug]/related": () => import("../../src/app/api/v1/courses/[slug]/related/route"),
  "GET /batches": () => import("../../src/app/api/v1/batches/route"),
  "GET /search": () => import("../../src/app/api/v1/search/route"),
  "GET /health": () => import("../../src/app/api/v1/health/route"),
  "GET /seller": () => import("../../src/app/api/v1/seller/route"),
  "GET /pages": () => import("../../src/app/api/v1/pages/route"),
  "GET /pages/[key]": () => import("../../src/app/api/v1/pages/[key]/route"),
  "GET /articles": () => import("../../src/app/api/v1/articles/route"),
  "GET /articles/[slug]": () => import("../../src/app/api/v1/articles/[slug]/route"),
  "GET /faqs": () => import("../../src/app/api/v1/faqs/route"),
  "GET /tutors": () => import("../../src/app/api/v1/tutors/route"),
  "GET /reviews": () => import("../../src/app/api/v1/reviews/route"),
  "GET /saved-courses": () => import("../../src/app/api/v1/saved-courses/route"),
  "GET /wishlist": () => import("../../src/app/api/v1/wishlist/route"),
  "PUT /wishlist/[id]": () => import("../../src/app/api/v1/wishlist/[courseId]/route"),
  "DELETE /wishlist/[id]": () => import("../../src/app/api/v1/wishlist/[courseId]/route"),
  "PUT /waitlist/[id]": () => import("../../src/app/api/v1/waitlist/[courseId]/route"),
  "DELETE /waitlist/[id]": () => import("../../src/app/api/v1/waitlist/[courseId]/route"),
  "GET /courses/[slug]/enrolment": () => import("../../src/app/api/v1/courses/[slug]/enrolment/route"),
  "POST /checkout": () => import("../../src/app/api/v1/checkout/route"),
  "GET /orders": () => import("../../src/app/api/v1/orders/route"),
  "GET /orders/[id]": () => import("../../src/app/api/v1/orders/[orderId]/route"),
  "GET /orders/[id]/refund-terms": () => import("../../src/app/api/v1/orders/[orderId]/refund-terms/route"),
  "POST /orders/[id]/pay": () => import("../../src/app/api/v1/orders/[orderId]/pay/route"),
  "POST /orders/[id]/cancel": () => import("../../src/app/api/v1/orders/[orderId]/cancel/route"),
  "GET /my-courses": () => import("../../src/app/api/v1/my-courses/route"),
  "GET /receipts/[id]": () => import("../../src/app/api/v1/receipts/[receiptId]/route"),
  "POST /orders/[id]/refunds": () => import("../../src/app/api/v1/orders/[orderId]/refunds/route"),
  "POST /orders/[id]/refunds/[refundId]/withdraw": () => import("../../src/app/api/v1/orders/[orderId]/refunds/[refundId]/withdraw/route"),
  "GET /managed-orders": () => import("../../src/app/api/v1/managed-orders/route"),
  "GET /managed-orders/[id]": () => import("../../src/app/api/v1/managed-orders/[id]/route"),
  "POST /managed-orders/[id]/resolve": () => import("../../src/app/api/v1/managed-orders/[id]/resolve/route"),
  "GET /managed-payments": () => import("../../src/app/api/v1/managed-payments/route"),
  "GET /managed-refunds": () => import("../../src/app/api/v1/managed-refunds/route"),
  "POST /managed-refunds": () => import("../../src/app/api/v1/managed-refunds/route"),
  "GET /managed-refunds/[id]": () => import("../../src/app/api/v1/managed-refunds/[id]/route"),
  "POST /managed-refunds/[id]/actions": () => import("../../src/app/api/v1/managed-refunds/[id]/actions/route"),
  "GET /notifications": () => import("../../src/app/api/v1/notifications/route"),
  "POST /notifications/read": () => import("../../src/app/api/v1/notifications/read/route"),
  "GET /failed-emails": () => import("../../src/app/api/v1/failed-emails/route"),
  "POST /failed-emails/[id]/retry": () => import("../../src/app/api/v1/failed-emails/[id]/retry/route"),
  "POST /jobs": () => import("../../src/app/api/v1/jobs/route"),
  "POST /payment-messages": () => import("../../src/app/api/v1/payment-messages/route"),
  "GET /cart": () => import("../../src/app/api/v1/cart/route"),
  "PUT /cart/items/[id]": () => import("../../src/app/api/v1/cart/items/[courseId]/route"),
  "DELETE /cart/items/[id]": () => import("../../src/app/api/v1/cart/items/[courseId]/route"),
  "PUT /cart/coupon": () => import("../../src/app/api/v1/cart/coupon/route"),
  "DELETE /cart/coupon": () => import("../../src/app/api/v1/cart/coupon/route"),
  "GET /tickets": () => import("../../src/app/api/v1/tickets/route"),
  "POST /tickets": () => import("../../src/app/api/v1/tickets/route"),
  "GET /tickets/[id]": () => import("../../src/app/api/v1/tickets/[id]/route"),
  "POST /tickets/[id]/messages": () => import("../../src/app/api/v1/tickets/[id]/messages/route"),
  "POST /tickets/[id]/close": () => import("../../src/app/api/v1/tickets/[id]/close/route"),
  "GET /managed-tickets": () => import("../../src/app/api/v1/managed-tickets/route"),
  "GET /managed-tickets/[id]": () => import("../../src/app/api/v1/managed-tickets/[id]/route"),
  "POST /managed-tickets/[id]/actions": () => import("../../src/app/api/v1/managed-tickets/[id]/actions/route"),
  "POST /managed-tickets/[id]/messages": () => import("../../src/app/api/v1/managed-tickets/[id]/messages/route"),
  "POST /managed-tickets/[id]/parent-contact": () => import("../../src/app/api/v1/managed-tickets/[id]/parent-contact/route"),
  "POST /managed-tickets/[id]/parent-calls": () => import("../../src/app/api/v1/managed-tickets/[id]/parent-calls/route"),
  "GET /learning-options": () => import("../../src/app/api/v1/learning-options/route"),
  "POST /files": () => import("../../src/app/api/v1/files/route"),
  "GET /files/[id]": () => import("../../src/app/api/v1/files/[id]/route"),
  "POST /files/[id]/complete": () => import("../../src/app/api/v1/files/[id]/complete/route"),
  "GET /files/[id]/content": () => import("../../src/app/api/v1/files/[id]/content/route"),
  "PUT /files/[id]/bytes": () => import("../../src/app/api/v1/files/[id]/bytes/route"),
  "GET /videos": () => import("../../src/app/api/v1/videos/route"),
  "POST /videos": () => import("../../src/app/api/v1/videos/route"),
  "GET /videos/[id]": () => import("../../src/app/api/v1/videos/[id]/route"),
  "PUT /videos/[id]": () => import("../../src/app/api/v1/videos/[id]/route"),
  "POST /videos/[id]/upload": () => import("../../src/app/api/v1/videos/[id]/upload/route"),
  "PUT /videos/[id]/bytes": () => import("../../src/app/api/v1/videos/[id]/bytes/route"),
  "POST /videos/[id]/actions": () => import("../../src/app/api/v1/videos/[id]/actions/route"),
  "POST /videos/[id]/preview": () => import("../../src/app/api/v1/videos/[id]/preview/route"),
  "PUT /videos/[id]/captions/[language]": () => import("../../src/app/api/v1/videos/[id]/captions/[language]/route"),
  "DELETE /videos/[id]/captions/[language]": () => import("../../src/app/api/v1/videos/[id]/captions/[language]/route"),
  "GET /simulated-videos/[id]": () => import("../../src/app/api/v1/simulated-videos/[id]/route"),
  "POST /video-messages": () => import("../../src/app/api/v1/video-messages/route"),
  "GET /student-home": () => import("../../src/app/api/v1/student-home/route"),
  "GET /my-courses/[courseId]": () => import("../../src/app/api/v1/my-courses/[courseId]/route"),
  "GET /my-courses/[courseId]/lessons/[lessonId]": () => import("../../src/app/api/v1/my-courses/[courseId]/lessons/[lessonId]/route"),
  "PUT /my-courses/[courseId]/lessons/[lessonId]/done": () => import("../../src/app/api/v1/my-courses/[courseId]/lessons/[lessonId]/done/route"),
  "POST /my-courses/[courseId]/lessons/[lessonId]/playback": () => import("../../src/app/api/v1/my-courses/[courseId]/lessons/[lessonId]/playback/route"),
  "PUT /playbacks/[id]/progress": () => import("../../src/app/api/v1/playbacks/[id]/progress/route"),
  "GET /documents": () => import("../../src/app/api/v1/documents/route"),
  "GET /documents/[id]": () => import("../../src/app/api/v1/documents/[id]/route"),
  "PUT /documents/[id]/place": () => import("../../src/app/api/v1/documents/[id]/place/route"),
  "GET /managed-refunds/[id]/usage": () => import("../../src/app/api/v1/managed-refunds/[id]/usage/route"),
  "GET /notes": () => import("../../src/app/api/v1/notes/route"),
  "POST /notes": () => import("../../src/app/api/v1/notes/route"),
  "GET /notes/[id]": () => import("../../src/app/api/v1/notes/[id]/route"),
  "PUT /notes/[id]": () => import("../../src/app/api/v1/notes/[id]/route"),
  "DELETE /notes/[id]": () => import("../../src/app/api/v1/notes/[id]/route"),
  "GET /note-folders": () => import("../../src/app/api/v1/note-folders/route"),
  "PUT /note-folders/[id]": () => import("../../src/app/api/v1/note-folders/[id]/route"),
  "DELETE /note-folders/[id]": () => import("../../src/app/api/v1/note-folders/[id]/route"),
  "GET /tests": () => import("../../src/app/api/v1/tests/route"),
  "GET /practice-topics": () => import("../../src/app/api/v1/practice-topics/route"),
  "GET /attempts": () => import("../../src/app/api/v1/attempts/route"),
  "POST /attempts": () => import("../../src/app/api/v1/attempts/route"),
  "GET /attempts/[id]": () => import("../../src/app/api/v1/attempts/[id]/route"),
  "PUT /attempts/[id]/answers/[partId]": () => import("../../src/app/api/v1/attempts/[id]/answers/[partId]/route"),
  "POST /attempts/[id]/submit": () => import("../../src/app/api/v1/attempts/[id]/submit/route"),
  "GET /attempts/[id]/result": () => import("../../src/app/api/v1/attempts/[id]/result/route"),
  "PUT /attempts/[id]/self-marks/[partId]": () => import("../../src/app/api/v1/attempts/[id]/self-marks/[partId]/route"),
  "GET /mistakes": () => import("../../src/app/api/v1/mistakes/route"),
  "PUT /mistakes/[id]": () => import("../../src/app/api/v1/mistakes/[id]/route"),
  "GET /revision-tasks": () => import("../../src/app/api/v1/revision-tasks/route"),
  "POST /revision-tasks": () => import("../../src/app/api/v1/revision-tasks/route"),
  "PUT /revision-tasks/[id]": () => import("../../src/app/api/v1/revision-tasks/[id]/route"),
  "DELETE /revision-tasks/[id]": () => import("../../src/app/api/v1/revision-tasks/[id]/route"),
  "GET /flashcards": () => import("../../src/app/api/v1/flashcards/route"),
  "POST /flashcards": () => import("../../src/app/api/v1/flashcards/route"),
  "PUT /flashcards/[id]": () => import("../../src/app/api/v1/flashcards/[id]/route"),
  "DELETE /flashcards/[id]": () => import("../../src/app/api/v1/flashcards/[id]/route"),
  "POST /flashcards/[id]/ratings": () => import("../../src/app/api/v1/flashcards/[id]/ratings/route"),
  "GET /question-imports": () => import("../../src/app/api/v1/question-imports/route"),
  "POST /question-imports": () => import("../../src/app/api/v1/question-imports/route"),
  "GET /question-imports/[id]": () => import("../../src/app/api/v1/question-imports/[id]/route"),
  "POST /question-imports/[id]/commit": () => import("../../src/app/api/v1/question-imports/[id]/commit/route"),
  "POST /question-imports/[id]/reverse": () => import("../../src/app/api/v1/question-imports/[id]/reverse/route"),
  "GET /tasks": () => import("../../src/app/api/v1/tasks/route"),
  "GET /tasks/[id]": () => import("../../src/app/api/v1/tasks/[id]/route"),
  "PUT /tasks/[id]/draft": () => import("../../src/app/api/v1/tasks/[id]/draft/route"),
  "POST /tasks/[id]/submit": () => import("../../src/app/api/v1/tasks/[id]/submit/route"),
  "PUT /tasks/[id]/versions/[number]/self-check": () => import("../../src/app/api/v1/tasks/[id]/versions/[number]/self-check/route"),
  "GET /written-work": () => import("../../src/app/api/v1/written-work/route"),
  "GET /written-work/[id]": () => import("../../src/app/api/v1/written-work/[id]/route"),
  "GET /managed-tasks": () => import("../../src/app/api/v1/managed-tasks/route"),
  "POST /managed-tasks": () => import("../../src/app/api/v1/managed-tasks/route"),
  "GET /managed-tasks/[id]": () => import("../../src/app/api/v1/managed-tasks/[id]/route"),
  "PUT /managed-tasks/[id]": () => import("../../src/app/api/v1/managed-tasks/[id]/route"),
  "POST /managed-tasks/[id]/actions": () => import("../../src/app/api/v1/managed-tasks/[id]/actions/route"),
  "GET /bank-questions": () => import("../../src/app/api/v1/bank-questions/route"),
  "POST /bank-questions": () => import("../../src/app/api/v1/bank-questions/route"),
  "GET /bank-questions/[id]": () => import("../../src/app/api/v1/bank-questions/[id]/route"),
  "PUT /bank-questions/[id]": () => import("../../src/app/api/v1/bank-questions/[id]/route"),
  "POST /bank-questions/[id]/actions": () => import("../../src/app/api/v1/bank-questions/[id]/actions/route"),
  "GET /managed-tests": () => import("../../src/app/api/v1/managed-tests/route"),
  "POST /managed-tests": () => import("../../src/app/api/v1/managed-tests/route"),
  "GET /managed-tests/[id]": () => import("../../src/app/api/v1/managed-tests/[id]/route"),
  "PUT /managed-tests/[id]": () => import("../../src/app/api/v1/managed-tests/[id]/route"),
  "POST /managed-tests/[id]/actions": () => import("../../src/app/api/v1/managed-tests/[id]/actions/route"),
  "GET /managed-documents": () => import("../../src/app/api/v1/managed-documents/route"),
  "POST /managed-documents": () => import("../../src/app/api/v1/managed-documents/route"),
  "GET /managed-documents/[id]": () => import("../../src/app/api/v1/managed-documents/[id]/route"),
  "PUT /managed-documents/[id]": () => import("../../src/app/api/v1/managed-documents/[id]/route"),
  "POST /managed-documents/[id]/actions": () => import("../../src/app/api/v1/managed-documents/[id]/actions/route"),
  "GET /managed-courses/[id]/materials": () => import("../../src/app/api/v1/managed-courses/[id]/materials/route"),
  "GET /managed-courses/[id]/materials/[materialId]": () => import("../../src/app/api/v1/managed-courses/[id]/materials/[materialId]/route"),
  "GET /coupons": () => import("../../src/app/api/v1/coupons/route"),
  "POST /coupons": () => import("../../src/app/api/v1/coupons/route"),
  "PUT /coupons/[id]": () => import("../../src/app/api/v1/coupons/[id]/route"),
  "GET /study-plan": () => import("../../src/app/api/v1/study-plan/route"),
  "PUT /study-plan": () => import("../../src/app/api/v1/study-plan/route"),
  "GET /study-plan/entries": () => import("../../src/app/api/v1/study-plan/entries/route"),
  "POST /study-plan/entries": () => import("../../src/app/api/v1/study-plan/entries/route"),
  "PUT /study-plan/entries/[id]": () => import("../../src/app/api/v1/study-plan/entries/[id]/route"),
  "DELETE /study-plan/entries/[id]": () => import("../../src/app/api/v1/study-plan/entries/[id]/route"),
  "POST /study-plan/proposals": () => import("../../src/app/api/v1/study-plan/proposals/route"),
  "POST /study-plan/proposals/[id]/accept": () => import("../../src/app/api/v1/study-plan/proposals/[id]/accept/route"),
  "POST /study-sessions": () => import("../../src/app/api/v1/study-sessions/route"),
  "GET /exam-dates": () => import("../../src/app/api/v1/exam-dates/route"),
  "GET /managed-exam-dates": () => import("../../src/app/api/v1/managed-exam-dates/route"),
  "POST /managed-exam-dates": () => import("../../src/app/api/v1/managed-exam-dates/route"),
  "GET /managed-exam-dates/[id]": () => import("../../src/app/api/v1/managed-exam-dates/[id]/route"),
  "PUT /managed-exam-dates/[id]": () => import("../../src/app/api/v1/managed-exam-dates/[id]/route"),
  "POST /managed-exam-dates/[id]/actions": () => import("../../src/app/api/v1/managed-exam-dates/[id]/actions/route"),
  "GET /performance": () => import("../../src/app/api/v1/performance/route"),
  "GET /performance/periods": () => import("../../src/app/api/v1/performance/periods/route"),
  "GET /performance/periods/[key]": () => import("../../src/app/api/v1/performance/periods/[key]/route"),
  "GET /managed-courses/[id]/performance": () => import("../../src/app/api/v1/managed-courses/[id]/performance/route"),
  "GET /managed-courses/[id]/students": () => import("../../src/app/api/v1/managed-courses/[id]/students/route"),
  "GET /jupas/programmes": () => import("../../src/app/api/v1/jupas/programmes/route"),
  "GET /jupas/programmes/[code]": () => import("../../src/app/api/v1/jupas/programmes/[code]/route"),
  "GET /jupas/plan": () => import("../../src/app/api/v1/jupas/plan/route"),
  "PUT /jupas/plan": () => import("../../src/app/api/v1/jupas/plan/route"),
  "POST /jupas/comparisons": () => import("../../src/app/api/v1/jupas/comparisons/route"),
  "GET /managed-jupas": () => import("../../src/app/api/v1/managed-jupas/route"),
  "POST /managed-jupas": () => import("../../src/app/api/v1/managed-jupas/route"),
  "GET /managed-jupas/[id]": () => import("../../src/app/api/v1/managed-jupas/[id]/route"),
  "PUT /managed-jupas/[id]": () => import("../../src/app/api/v1/managed-jupas/[id]/route"),
  "POST /managed-jupas/[id]/actions": () => import("../../src/app/api/v1/managed-jupas/[id]/actions/route"),
  "GET /managed-jupas/[id]/programmes": () => import("../../src/app/api/v1/managed-jupas/[id]/programmes/route"),
  "PUT /managed-jupas/[id]/programmes/[code]": () => import("../../src/app/api/v1/managed-jupas/[id]/programmes/[code]/route"),
  "DELETE /managed-jupas/[id]/programmes/[code]": () => import("../../src/app/api/v1/managed-jupas/[id]/programmes/[code]/route"),
  "POST /managed-jupas/[id]/check": () => import("../../src/app/api/v1/managed-jupas/[id]/check/route"),
  "GET /certificates": () => import("../../src/app/api/v1/certificates/route"),
  "POST /certificates": () => import("../../src/app/api/v1/certificates/route"),
  "GET /achievements": () => import("../../src/app/api/v1/achievements/route"),
  "GET /certificate-checks/[code]": () => import("../../src/app/api/v1/certificate-checks/[code]/route"),
  "GET /managed-certificates": () => import("../../src/app/api/v1/managed-certificates/route"),
  "POST /managed-certificates/[id]/revoke": () => import("../../src/app/api/v1/managed-certificates/[id]/revoke/route"),
  "GET /community/profile": () => import("../../src/app/api/v1/community/profile/route"),
  "PUT /community/profile": () => import("../../src/app/api/v1/community/profile/route"),
  "GET /community/boards": () => import("../../src/app/api/v1/community/boards/route"),
  "PUT /community/boards/[id]/membership": () => import("../../src/app/api/v1/community/boards/[id]/membership/route"),
  "GET /community/threads": () => import("../../src/app/api/v1/community/threads/route"),
  "POST /community/threads": () => import("../../src/app/api/v1/community/threads/route"),
  "GET /community/threads/[id]": () => import("../../src/app/api/v1/community/threads/[id]/route"),
  "GET /community/threads/[id]/replies": () => import("../../src/app/api/v1/community/threads/[id]/replies/route"),
  "POST /community/threads/[id]/replies": () => import("../../src/app/api/v1/community/threads/[id]/replies/route"),
  "PUT /community/threads/[id]/mine": () => import("../../src/app/api/v1/community/threads/[id]/mine/route"),
  "PUT /community/threads/[id]/answer": () => import("../../src/app/api/v1/community/threads/[id]/answer/route"),
  "PUT /community/posts/[id]": () => import("../../src/app/api/v1/community/posts/[id]/route"),
  "DELETE /community/posts/[id]": () => import("../../src/app/api/v1/community/posts/[id]/route"),
  "GET /community/posts/[id]/history": () => import("../../src/app/api/v1/community/posts/[id]/history/route"),
  "PUT /community/posts/[id]/helpful": () => import("../../src/app/api/v1/community/posts/[id]/helpful/route"),
  "POST /community/posts/[id]/reports": () => import("../../src/app/api/v1/community/posts/[id]/reports/route"),
  "GET /community/blocks": () => import("../../src/app/api/v1/community/blocks/route"),
  "PUT /community/blocks/[authorId]": () => import("../../src/app/api/v1/community/blocks/[authorId]/route"),
  "GET /community/decisions": () => import("../../src/app/api/v1/community/decisions/route"),
  "POST /community/decisions/[id]/appeal": () => import("../../src/app/api/v1/community/decisions/[id]/appeal/route"),
  "GET /moderation-cases": () => import("../../src/app/api/v1/moderation-cases/route"),
  "GET /moderation-cases/[id]": () => import("../../src/app/api/v1/moderation-cases/[id]/route"),
  "POST /moderation-cases/[id]/actions": () => import("../../src/app/api/v1/moderation-cases/[id]/actions/route"),
  "POST /moderation-cases/[id]/author": () => import("../../src/app/api/v1/moderation-cases/[id]/author/route"),
  "GET /managed-boards": () => import("../../src/app/api/v1/managed-boards/route"),
  "POST /managed-boards": () => import("../../src/app/api/v1/managed-boards/route"),
  "PUT /managed-boards/[id]": () => import("../../src/app/api/v1/managed-boards/[id]/route"),
  "GET /support-options": () => import("../../src/app/api/v1/support-options/route"),
  "PUT /tickets/[id]/feedback": () => import("../../src/app/api/v1/tickets/[id]/feedback/route"),
  "GET /managed-cases": () => import("../../src/app/api/v1/managed-cases/route"),
  "GET /managed-tickets/[id]/case": () => import("../../src/app/api/v1/managed-tickets/[id]/case/route"),
  "POST /managed-tickets/[id]/case/actions": () => import("../../src/app/api/v1/managed-tickets/[id]/case/actions/route"),
  "GET /support-staff": () => import("../../src/app/api/v1/support-staff/route"),
  "GET /escalations": () => import("../../src/app/api/v1/escalations/route"),
  "POST /escalations/[id]/answer": () => import("../../src/app/api/v1/escalations/[id]/answer/route"),
  "GET /reply-templates": () => import("../../src/app/api/v1/reply-templates/route"),
  "POST /reply-templates": () => import("../../src/app/api/v1/reply-templates/route"),
  "PUT /reply-templates/[id]": () => import("../../src/app/api/v1/reply-templates/[id]/route"),
  "GET /support-report": () => import("../../src/app/api/v1/support-report/route"),
  "GET /daily-game": () => import("../../src/app/api/v1/daily-game/route"),
  "POST /game-attempts": () => import("../../src/app/api/v1/game-attempts/route"),
  "GET /game-attempts": () => import("../../src/app/api/v1/game-attempts/route"),
  "GET /game-attempts/[id]": () => import("../../src/app/api/v1/game-attempts/[id]/route"),
  "PUT /game-attempts/[id]/answers/[partId]": () => import("../../src/app/api/v1/game-attempts/[id]/answers/[partId]/route"),
  "POST /game-attempts/[id]/questions/[questionId]/hint": () => import("../../src/app/api/v1/game-attempts/[id]/questions/[questionId]/hint/route"),
  "POST /game-attempts/[id]/finish": () => import("../../src/app/api/v1/game-attempts/[id]/finish/route"),
  "GET /game-attempts/[id]/result": () => import("../../src/app/api/v1/game-attempts/[id]/result/route"),
  "GET /game-questions": () => import("../../src/app/api/v1/game-questions/route"),
  "POST /game-questions": () => import("../../src/app/api/v1/game-questions/route"),
  "GET /game-questions/[id]": () => import("../../src/app/api/v1/game-questions/[id]/route"),
  "PUT /game-questions/[id]/hint": () => import("../../src/app/api/v1/game-questions/[id]/hint/route"),
  "POST /game-questions/decisions": () => import("../../src/app/api/v1/game-questions/decisions/route"),
  "GET /game-sets": () => import("../../src/app/api/v1/game-sets/route"),
  "PUT /game-sets/[subject]/[day]": () => import("../../src/app/api/v1/game-sets/[subject]/[day]/route"),
  "GET /assistant-options": () => import("../../src/app/api/v1/assistant-options/route"),
  "GET /ai-conversations": () => import("../../src/app/api/v1/ai-conversations/route"),
  "POST /ai-conversations": () => import("../../src/app/api/v1/ai-conversations/route"),
  "GET /ai-conversations/[id]": () => import("../../src/app/api/v1/ai-conversations/[id]/route"),
  "DELETE /ai-conversations/[id]": () => import("../../src/app/api/v1/ai-conversations/[id]/route"),
  "POST /ai-conversations/[id]/messages": () => import("../../src/app/api/v1/ai-conversations/[id]/messages/route"),
  "PUT /ai-messages/[id]/rating": () => import("../../src/app/api/v1/ai-messages/[id]/rating/route"),
  "POST /ai-messages/[id]/flashcards": () => import("../../src/app/api/v1/ai-messages/[id]/flashcards/route"),
  "GET /ai-drafts": () => import("../../src/app/api/v1/ai-drafts/route"),
  "POST /ai-drafts": () => import("../../src/app/api/v1/ai-drafts/route"),
  "GET /ai-drafts/[id]": () => import("../../src/app/api/v1/ai-drafts/[id]/route"),
  "DELETE /ai-drafts/[id]": () => import("../../src/app/api/v1/ai-drafts/[id]/route"),
  "POST /ai-drafts/[id]/keep": () => import("../../src/app/api/v1/ai-drafts/[id]/keep/route"),
  "GET /managed-ai": () => import("../../src/app/api/v1/managed-ai/route"),
  "PUT /managed-ai": () => import("../../src/app/api/v1/managed-ai/route"),
  "GET /managed-ai/reports": () => import("../../src/app/api/v1/managed-ai/reports/route"),
  "POST /managed-ai/reports/[id]/done": () => import("../../src/app/api/v1/managed-ai/reports/[id]/done/route"),
  "POST /help-chats/ticket": () => import("../../src/app/api/v1/help-chats/ticket/route"),
  "GET /learners": () => import("../../src/app/api/v1/learners/route"),
  "GET /learners/[id]": () => import("../../src/app/api/v1/learners/[id]/route"),
  "POST /learners/[id]/notes": () => import("../../src/app/api/v1/learners/[id]/notes/route"),
  "POST /learners/[id]/actions": () => import("../../src/app/api/v1/learners/[id]/actions/route"),
  "GET /enrolments": () => import("../../src/app/api/v1/enrolments/route"),
  "POST /access-changes/previews": () => import("../../src/app/api/v1/access-changes/previews/route"),
  "POST /exports": () => import("../../src/app/api/v1/exports/route"),
  "POST /access-changes": () => import("../../src/app/api/v1/access-changes/route"),
  "GET /managed-tutors": () => import("../../src/app/api/v1/managed-tutors/route"),
  "POST /managed-courses/[id]/owner": () => import("../../src/app/api/v1/managed-courses/[id]/owner/route"),
  "POST /managed-courses/[id]/copies": () => import("../../src/app/api/v1/managed-courses/[id]/copies/route"),
  "GET /featured-courses": () => import("../../src/app/api/v1/featured-courses/route"),
  "PUT /featured-courses": () => import("../../src/app/api/v1/featured-courses/route"),
  "GET /content-library": () => import("../../src/app/api/v1/content-library/route"),
  "GET /video-usage": () => import("../../src/app/api/v1/video-usage/route"),
  "GET /audit-log": () => import("../../src/app/api/v1/audit-log/route"),
  "GET /permission-table": () => import("../../src/app/api/v1/permission-table/route"),
  "GET /site-settings": () => import("../../src/app/api/v1/site-settings/route"),
  "PUT /site-settings": () => import("../../src/app/api/v1/site-settings/route"),
  "GET /integrations": () => import("../../src/app/api/v1/integrations/route"),
  "POST /integrations/[key]/check": () => import("../../src/app/api/v1/integrations/[key]/check/route"),
  "GET /status": () => import("../../src/app/api/v1/status/route"),
  "GET /account/preferences": () => import("../../src/app/api/v1/account/preferences/route"),
  "PUT /account/preferences": () => import("../../src/app/api/v1/account/preferences/route"),
  "GET /account/notification-preferences": () => import("../../src/app/api/v1/account/notification-preferences/route"),
  "PUT /account/notification-preferences": () => import("../../src/app/api/v1/account/notification-preferences/route"),
  "GET /email-deliveries": () => import("../../src/app/api/v1/email-deliveries/route"),
  "GET /managed-announcements": () => import("../../src/app/api/v1/managed-announcements/route"),
  "POST /managed-announcements": () => import("../../src/app/api/v1/managed-announcements/route"),
  "PUT /managed-announcements/[id]": () => import("../../src/app/api/v1/managed-announcements/[id]/route"),
  "POST /managed-announcements/[id]/actions": () => import("../../src/app/api/v1/managed-announcements/[id]/actions/route"),
  "GET /announcements/[id]": () => import("../../src/app/api/v1/announcements/[id]/route"),
  "GET /site-media": () => import("../../src/app/api/v1/site-media/route"),
  "POST /site-media": () => import("../../src/app/api/v1/site-media/route"),
  "GET /site-media/[id]/picture": () => import("../../src/app/api/v1/site-media/[id]/picture/route"),
  "GET /banners": () => import("../../src/app/api/v1/banners/route"),
  "POST /banner-events": () => import("../../src/app/api/v1/banner-events/route"),
  "PUT /site-media/[id]": () => import("../../src/app/api/v1/site-media/[id]/route"),
  "GET /site-menus": () => import("../../src/app/api/v1/site-menus/route"),
  "GET /managed-menus": () => import("../../src/app/api/v1/managed-menus/route"),
  "PUT /managed-menus": () => import("../../src/app/api/v1/managed-menus/route"),
  "GET /campaigns": () => import("../../src/app/api/v1/campaigns/route"),
  "POST /campaigns": () => import("../../src/app/api/v1/campaigns/route"),
  "GET /campaigns/[id]": () => import("../../src/app/api/v1/campaigns/[id]/route"),
  "PUT /campaigns/[id]": () => import("../../src/app/api/v1/campaigns/[id]/route"),
  "POST /campaigns/[id]/actions": () => import("../../src/app/api/v1/campaigns/[id]/actions/route"),
  "GET /managed-banners": () => import("../../src/app/api/v1/managed-banners/route"),
  "POST /managed-banners": () => import("../../src/app/api/v1/managed-banners/route"),
  "PUT /managed-banners/[id]": () => import("../../src/app/api/v1/managed-banners/[id]/route"),
  "GET /disputes": () => import("../../src/app/api/v1/disputes/route"),
  "GET /disputes/[id]": () => import("../../src/app/api/v1/disputes/[id]/route"),
  "POST /disputes/[id]/notes": () => import("../../src/app/api/v1/disputes/[id]/notes/route"),
  "POST /disputes/[id]/evidence": () => import("../../src/app/api/v1/disputes/[id]/evidence/route"),
  "POST /former-purchases/[id]/answer": () => import("../../src/app/api/v1/former-purchases/[id]/answer/route"),
  "GET /former-purchases": () => import("../../src/app/api/v1/former-purchases/route"),
  "PUT /migration-batches/[id]/comparison/problems/[problemId]": () => import("../../src/app/api/v1/migration-batches/[id]/comparison/problems/[problemId]/route"),
  "GET /migration-batches/[id]/comparison": () => import("../../src/app/api/v1/migration-batches/[id]/comparison/route"),
  "POST /migration-batches/[id]/import": () => import("../../src/app/api/v1/migration-batches/[id]/import/route"),
  "POST /migration-batches/[id]/open": () => import("../../src/app/api/v1/migration-batches/[id]/open/route"),
  "GET /migration-batches/[id]/orders": () => import("../../src/app/api/v1/migration-batches/[id]/orders/route"),
  "POST /migration-batches/[id]/pause": () => import("../../src/app/api/v1/migration-batches/[id]/pause/route"),
  "POST /migration-batches/[id]/recheck": () => import("../../src/app/api/v1/migration-batches/[id]/recheck/route"),
  "GET /migration-batches/[id]/report": () => import("../../src/app/api/v1/migration-batches/[id]/report/route"),
  "POST /migration-batches/[id]/resume": () => import("../../src/app/api/v1/migration-batches/[id]/resume/route"),
  "GET /migration-batches/[id]/reversal": () => import("../../src/app/api/v1/migration-batches/[id]/reversal/route"),
  "POST /migration-batches/[id]/reverse": () => import("../../src/app/api/v1/migration-batches/[id]/reverse/route"),
  "GET /migration-batches/[id]": () => import("../../src/app/api/v1/migration-batches/[id]/route"),
  "GET /migration-batches": () => import("../../src/app/api/v1/migration-batches/route"),
  "POST /migration-batches": () => import("../../src/app/api/v1/migration-batches/route"),
  "PUT /migration-orders/[id]/decision": () => import("../../src/app/api/v1/migration-orders/[id]/decision/route"),
  "PUT /migration-products/[id]": () => import("../../src/app/api/v1/migration-products/[id]/route"),
  "GET /migration-products": () => import("../../src/app/api/v1/migration-products/route"),
  "PUT /migration/cutoff": () => import("../../src/app/api/v1/migration/cutoff/route"),
  "GET /migration": () => import("../../src/app/api/v1/migration/route"),
  "GET /site-health": () => import("../../src/app/api/v1/site-health/route"),
  "PUT /site-health/limits/[key]": () => import("../../src/app/api/v1/site-health/limits/[key]/route"),
  "GET /alerts": () => import("../../src/app/api/v1/alerts/route"),
  "POST /alerts/[id]/actions": () => import("../../src/app/api/v1/alerts/[id]/actions/route"),
  "POST /alerts/drill": () => import("../../src/app/api/v1/alerts/drill/route"),
  "GET /alert-recipients": () => import("../../src/app/api/v1/alert-recipients/route"),
  "PUT /alert-recipients": () => import("../../src/app/api/v1/alert-recipients/route"),
  "GET /drills": () => import("../../src/app/api/v1/drills/route"),
  "POST /drills": () => import("../../src/app/api/v1/drills/route"),
  "GET /launch": () => import("../../src/app/api/v1/launch/route"),
  "PUT /launch/scope": () => import("../../src/app/api/v1/launch/scope/route"),
  "POST /launch/agreements": () => import("../../src/app/api/v1/launch/agreements/route"),
  "POST /launch/stage": () => import("../../src/app/api/v1/launch/stage/route"),
  "POST /launch/pause": () => import("../../src/app/api/v1/launch/pause/route"),
  "GET /launch-checks": () => import("../../src/app/api/v1/launch-checks/route"),
  "PUT /launch-checks/[key]": () => import("../../src/app/api/v1/launch-checks/[key]/route"),
  "GET /launch-issues": () => import("../../src/app/api/v1/launch-issues/route"),
  "POST /launch-issues": () => import("../../src/app/api/v1/launch-issues/route"),
  "PUT /launch-issues/[id]": () => import("../../src/app/api/v1/launch-issues/[id]/route"),
  "GET /pilot-learners": () => import("../../src/app/api/v1/pilot-learners/route"),
  "PUT /pilot-learners/[learnerId]": () => import("../../src/app/api/v1/pilot-learners/[learnerId]/route"),
  "DELETE /pilot-learners/[learnerId]": () => import("../../src/app/api/v1/pilot-learners/[learnerId]/route"),
  "GET /releases": () => import("../../src/app/api/v1/releases/route"),
  "GET /releases/[id]": () => import("../../src/app/api/v1/releases/[id]/route"),
  "POST /releases/[id]/reviews": () => import("../../src/app/api/v1/releases/[id]/reviews/route"),
  "POST /place-quotes": () => import("../../src/app/api/v1/place-quotes/route"),
  "GET /gifts": () => import("../../src/app/api/v1/gifts/route"),
  "POST /gifts": () => import("../../src/app/api/v1/gifts/route"),
  "POST /gifts/[id]/cancel": () => import("../../src/app/api/v1/gifts/[id]/cancel/route"),
  "GET /course-invitations": () => import("../../src/app/api/v1/course-invitations/route"),
  "POST /course-invitations/[id]/answer": () => import("../../src/app/api/v1/course-invitations/[id]/answer/route"),
  "GET /course-groups": () => import("../../src/app/api/v1/course-groups/route"),
  "POST /course-groups": () => import("../../src/app/api/v1/course-groups/route"),
  "GET /course-groups/[id]": () => import("../../src/app/api/v1/course-groups/[id]/route"),
  "GET /course-groups/[id]/members": () => import("../../src/app/api/v1/course-groups/[id]/members/route"),
  "POST /course-groups/[id]/members": () => import("../../src/app/api/v1/course-groups/[id]/members/route"),
  "POST /course-groups/[id]/members/[memberId]/remove": () => import("../../src/app/api/v1/course-groups/[id]/members/[memberId]/remove/route"),
  "GET /managed-groups": () => import("../../src/app/api/v1/managed-groups/route"),
  "POST /managed-groups": () => import("../../src/app/api/v1/managed-groups/route"),
  "POST /managed-groups/[id]/actions": () => import("../../src/app/api/v1/managed-groups/[id]/actions/route"),
  "GET /settlements": () => import("../../src/app/api/v1/settlements/route"),
  "POST /settlements": () => import("../../src/app/api/v1/settlements/route"),
  "GET /settlements/[id]": () => import("../../src/app/api/v1/settlements/[id]/route"),
  "GET /settlements/[id]/problems": () => import("../../src/app/api/v1/settlements/[id]/problems/route"),
  "PUT /settlements/[id]/problems/[problemId]": () => import("../../src/app/api/v1/settlements/[id]/problems/[problemId]/route"),
  "POST /settlements/[id]/accept": () => import("../../src/app/api/v1/settlements/[id]/accept/route"),
  "GET /finance-report": () => import("../../src/app/api/v1/finance-report/route"),
  "GET /compensation-rules": () => import("../../src/app/api/v1/compensation-rules/route"),
  "POST /compensation-rules": () => import("../../src/app/api/v1/compensation-rules/route"),
  "GET /earnings": () => import("../../src/app/api/v1/earnings/route"),
  "POST /earnings/[id]/actions": () => import("../../src/app/api/v1/earnings/[id]/actions/route"),
  "GET /my-earnings": () => import("../../src/app/api/v1/my-earnings/route"),
  "GET /analytics": () => import("../../src/app/api/v1/analytics/route"),
  "GET /feedback": () => import("../../src/app/api/v1/feedback/route"),
  "POST /feedback": () => import("../../src/app/api/v1/feedback/route"),
  "GET /managed-feedback": () => import("../../src/app/api/v1/managed-feedback/route"),
  "POST /managed-feedback/[id]/answer": () => import("../../src/app/api/v1/managed-feedback/[id]/answer/route"),
  "GET /tutor-ratings": () => import("../../src/app/api/v1/tutor-ratings/route"),
  "GET /policy-changes": () => import("../../src/app/api/v1/policy-changes/route"),
  "POST /policy-changes": () => import("../../src/app/api/v1/policy-changes/route"),
  "GET /data-requests": () => import("../../src/app/api/v1/data-requests/route"),
  "POST /data-requests": () => import("../../src/app/api/v1/data-requests/route"),
  "POST /data-requests/[id]/withdraw": () => import("../../src/app/api/v1/data-requests/[id]/withdraw/route"),
  "GET /managed-data-requests": () => import("../../src/app/api/v1/managed-data-requests/route"),
  "GET /managed-data-requests/[id]": () => import("../../src/app/api/v1/managed-data-requests/[id]/route"),
  "POST /managed-data-requests/[id]/actions": () => import("../../src/app/api/v1/managed-data-requests/[id]/actions/route"),
  "GET /retention": () => import("../../src/app/api/v1/retention/route"),
  "POST /retention/[id]": () => import("../../src/app/api/v1/retention/[id]/route"),
  "POST /data-requests/[id]/copy": () => import("../../src/app/api/v1/data-requests/[id]/copy/route"),
  "GET /offer-options": () => import("../../src/app/api/v1/offer-options/route"),
  "GET /subscription-plans": () => import("../../src/app/api/v1/subscription-plans/route"),
  "GET /managed-plans": () => import("../../src/app/api/v1/managed-plans/route"),
  "POST /managed-plans": () => import("../../src/app/api/v1/managed-plans/route"),
  "PUT /managed-plans/[id]": () => import("../../src/app/api/v1/managed-plans/[id]/route"),
  "GET /subscriptions": () => import("../../src/app/api/v1/subscriptions/route"),
  "POST /subscriptions": () => import("../../src/app/api/v1/subscriptions/route"),
  "POST /subscriptions/[id]/cancel": () => import("../../src/app/api/v1/subscriptions/[id]/cancel/route"),
  "GET /managed-subscriptions": () => import("../../src/app/api/v1/managed-subscriptions/route"),
  "GET /referral": () => import("../../src/app/api/v1/referral/route"),
};
export type Address = keyof typeof routes;
export const allAddresses = Object.keys(routes) as Address[];

type Handler = (request: Request) => Promise<Response>;

/** The real server code, on its own database, as the restricted roles. */
export interface TestServer {
  readonly database: TestDatabase;
  readonly messages: string;
  /** The folder in place of the file storage. */
  readonly files: string;
  /** Runs a query as the administrator, to arrange or inspect what no request can. */
  sql<Row extends object>(text: string, values?: unknown[]): Promise<Row[]>;
  stop(): Promise<void>;
}

export async function startServer(settings: Record<string, string> = {}): Promise<TestServer> {
  const database = await createTestDatabase();
  await migrate(database.migration);
  const messages = mkdtempSync(join(tmpdir(), "dse-messages-"));
  const files = mkdtempSync(join(tmpdir(), "dse-files-"));
  restartWith({
    APP_ENV: "test",
    APP_ORIGIN: origin,
    DATABASE_URL: database.runtime.href,
    AUTH_DATABASE_URL: database.signIn.href,
    PAYMENTS_DATABASE_URL: database.payments.href,
    JOBS_DATABASE_URL: database.jobs.href,
    AUTH_SECRET: "made-up-secret-for-tests-made-up-secret",
    SECOND_STEP_SECRET: "made-up-second-step-secret-for-tests",
    SIMULATED_MESSAGES_DIR: messages,
    LOCAL_FILES_DIR: files,
    // Otherwise an alert could come into the middle of any test that takes a minute.
    SITE_FIGURES: "false",
    VISITOR_ADDRESS_HEADER: "Visitor-Address",
    ...settings,
  });
  logLines.length = 0;
  for (const level of ["info", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((line: string) => void logLines.push(line));
  }
  const inside = new URL(database.admin);
  inside.pathname = database.migration.pathname;
  return {
    database,
    messages,
    files,
    sql: <Row extends object>(text: string, values: unknown[] = []) =>
      withClient(inside, async (client) => (await client.query<Row>(text, values)).rows),
    async stop() {
      await database.remove();
      // The server's idle connections notice first, and log it.
      await wait(50);
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      for (const folder of [messages, files]) rmSync(folder, { recursive: true, force: true });
    },
  };
}

/** Starts the server's code afresh with these settings, as a restart would. */
export function restartWith(settings: Record<string, string>): void {
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
  vi.resetModules();
}

interface Options {
  /** Left out for a repeat of an earlier request. */
  readonly key?: string;
  readonly headers?: Record<string, string>;
  /** Replaces the `[id]` in the address. */
  readonly id?: string;
  /** Replaces the other parts in brackets, such as `[kind]`. */
  readonly parts?: Record<string, string>;
  /** Such as `?limit=1`. */
  readonly query?: string;
}

/** Keeps its cookies and sends them back, as a browser does. */
export class Browser {
  readonly cookies = new Map<string, string>();

  /** `headers` go with every request, such as the browser's name or its network. */
  constructor(private readonly headers: Record<string, string> = {}) {}

  async send(
    address: Address,
    body?: unknown,
    { key = randomUUID(), headers = {}, id = "made-up", parts = {}, query = "" }: Options = {},
  ): Promise<Response> {
    const [method = "", path] = address.split(" ");
    const handlers = (await routes[address]()) as unknown as Record<string, Handler>;
    const response = await handlers[method]!(
      new Request(`${origin}/api/v1${path!.replace(/\[(\w+)\]/g, (_, name: string) => parts[name] ?? id)}${query}`, {
        method,
        body: body === undefined ? undefined : body instanceof Uint8Array ? new Uint8Array(body) : JSON.stringify(body),
        headers: {
          Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
          ...(method === "GET" ? {} : { Origin: origin, "Content-Type": "application/json", "Idempotency-Key": key }),
          ...this.headers,
          ...headers,
        },
      }),
    );
    for (const cookie of response.headers.getSetCookie()) {
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
      if (/Max-Age=0\b/.test(cookie)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }

  /** Sends a request that must succeed, and returns the viewer in its reply. */
  async viewer(address: Address = "GET /viewer", body?: unknown): Promise<Viewer | null> {
    const response = await this.send(address, body);
    if (!response.ok) throw new Error(`${address} answered ${response.status}: ${await response.text()}`);
    const reply: unknown = await response.json();
    return address === "GET /viewer" ? (reply as { viewer: Viewer | null }).viewer : viewerResponseSchema.parse(reply).viewer;
  }
}

export async function errorOf(response: Response) {
  const { error } = (await response.json()) as { error: { code: string; fields: unknown[]; retryAfterSeconds: number } };
  return error;
}

export type Registration = z.infer<typeof registerRequestSchema>;

export function registration(email: string, changes: Partial<Registration> = {}): Registration {
  return {
    email,
    password,
    firstName: "Tai Man",
    lastName: "Chan",
    nameOrder: "firstNameFirst",
    phone: "+85200000000",
    acceptedTerms: { terms: "draft-2026-12-26", privacy: "draft-2026-12-26" },
    marketingConsent: false,
    marketingShown: { wording: "registration-1", language: "en" },
    language: "en",
    ...changes,
  };
}

/** Registers through every step, as a person would. */
export async function registerFully(server: TestServer, email: string, changes?: Partial<Registration>): Promise<Browser> {
  const browser = new Browser();
  const details = registration(email, changes);
  const { challengeId } = codeChallengeSchema.parse(await (await browser.send("POST /auth/register", details)).json());
  await browser.viewer("POST /auth/register/confirm", { challengeId, code: await waitForCode(server.messages, email) });
  return browser;
}

/** Signs in someone whose details are saved, so nothing more is asked of a student. */
export async function signInAgain(email: string, headers?: Record<string, string>, typedPassword = password): Promise<Browser> {
  const browser = new Browser(headers);
  await browser.viewer("POST /auth/sign-in", { email, password: typedPassword });
  return browser;
}

/** Every code sent to an email or phone, oldest first. */
export const codesTo = (server: TestServer, to: string): string[] =>
  readSimulatedMessages(server.messages, to).flatMap((message) => ("code" in message ? message.code : []));

/** The kinds of message sent to an email, oldest first. */
export const kindsTo = (server: TestServer, to: string) => readSimulatedMessages(server.messages, to).map(({ kind }) => kind);

export const wrongFor = (code: string) => (code === "000000" ? "000001" : "000000");
