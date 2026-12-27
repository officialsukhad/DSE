import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { SubscriptionsPage } from "../../../../components/offers/subscriptions-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin");
export const generateMetadata = titledAs("subscriptions");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "admin");
  setRequestLocale(locale);
  return <SubscriptionsPage />;
}
