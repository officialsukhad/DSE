import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { StaffTicketsPage } from "../../../../components/commerce/staff-tickets-page";
import { TicketsPage } from "../../../../components/commerce/tickets-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("student", "support", "admin");
export const generateMetadata = titledAs("supportTickets");

/** A student's own tickets, or everyone's for staff. */
export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const owner = requireWorkspace(workspace, "student", "support", "admin");
  setRequestLocale(locale);
  if (owner === "student") return <TicketsPage />;
  return <StaffTicketsPage workspace={owner === "admin" ? "admin" : "support"} />;
}
