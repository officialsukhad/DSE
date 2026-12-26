import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { SessionDialog } from "../../../components/identity/session-dialog";
import { builtDestinations } from "../../../components/shell/built-destinations";
import { menuEntries } from "../../../components/shell/menu-entries";
import { WorkspaceFrame } from "../../../components/shell/workspace-frame";
import { signedInWorkspaces, workspaceSegments, workspaceWithSegment } from "../../../contracts/routes";
import { isLocale } from "../../../i18n/locales";

type LayoutProps = { params: Promise<{ locale: string; workspace: string }>; children: ReactNode };

export const metadata: Metadata = { robots: { index: false, follow: false } };

export const generateStaticParams = () =>
  signedInWorkspaces.map((workspace) => ({ workspace: workspaceSegments[workspace] }));

/** The pages of one workspace. They hold no personal data: the browser asks for that, and the server checks each request. */
export default async function WorkspaceLayout({ params, children }: LayoutProps) {
  const { locale, workspace: segment } = await params;
  const workspace = workspaceWithSegment(segment);
  if (!isLocale(locale) || !workspace) notFound();
  setRequestLocale(locale);
  const messages = await getMessages({ locale });
  const { a11y, account, action, course, coursePage, error, form, identity, staff, state, wishlist } = messages;
  const { workspace: names, workspacePage } = messages;
  // Only these have pages where staff write and publish.
  const isPublishing = workspace === "tutor" || workspace === "admin" || workspace === "content";
  const { buying, coupons, orders, review, staffOrders, staffRefunds, staffTickets, tickets } = messages;
  const { cart, myCourses, notifications, payment, refund } = messages;
  const isFinance = workspace === "finance" || workspace === "admin";
  const isMarketing = workspace === "marketing" || workspace === "admin";
  const isSupport = workspace === "support" || workspace === "admin";
  const { documents, attached, bank, cards, exam, files, home, imports, items, kept, materials, mistakes, myTasks, myTests, notebook, notes, paper, pdf, reader, results, revision, startTest, study, tasks, tests, video, videos, work } = messages;
  const { batch, content, courseEditor, publishing, reviews, site, subjects } = messages;
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{
        ...{ a11y, account, action, course, coursePage, error, form, identity, staff, state, wishlist },
        ...(isPublishing && { batch, content, courseEditor, publishing, reviews, site, subjects }),
        ...((workspace === "tutor" || workspace === "admin") && { attached, bank, documents, files, items, materials, paper, pdf, tasks, tests, video, videos }),
        ...(workspace === "tutor" && { buying, imports }),
        ...(workspace === "student" && { attached, cards, exam, files, home, kept, materials, mistakes, myTasks, myTests, notebook, notes, paper, pdf, reader, results, revision, startTest, study, video, work }),
        ...(workspace === "student" && { buying, cart, myCourses, notifications, orders, payment, refund, tickets }),
        ...(isFinance && { buying, orders, refund, review, staffOrders, staffRefunds }),
        ...(isMarketing && { buying, coupons, publishing, staffOrders }),
        ...(isSupport && { buying, orders, staffOrders, staffTickets, tickets }),
        workspace: names,
        workspacePage,
      }}
    >
      <Suspense>
        <WorkspaceFrame
          workspace={workspace}
          groups={menuEntries(locale, messages, workspace, builtDestinations[workspace] ?? [])}
        >
          {children}
        </WorkspaceFrame>
      </Suspense>
      <SessionDialog />
    </NextIntlClientProvider>
  );
}
