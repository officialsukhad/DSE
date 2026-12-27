import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { NotificationsPage } from "../../../../components/commerce/notifications-page";
import { FailedEmailsPage } from "../../../../components/operations/failed-emails-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("student", "admin");
export const generateMetadata = titledAs("notifications");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const asked = requireWorkspace(workspace, "student", "admin");
  setRequestLocale(locale);
  return asked === "admin" ? <FailedEmailsPage /> : <NotificationsPage />;
}
