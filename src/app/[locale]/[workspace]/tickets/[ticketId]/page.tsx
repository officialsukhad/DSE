import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { StaffTicketPage } from "../../../../../components/commerce/staff-tickets-page";
import { TicketPage } from "../../../../../components/commerce/tickets-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; ticketId: string }> };

export const generateMetadata = titledAs("supportTickets");

export default async function Page({ params }: Props) {
  const { locale, workspace, ticketId } = await params;
  const owner = requireWorkspace(workspace, "student", "support", "admin");
  setRequestLocale(locale);
  if (owner === "student") return <TicketPage ticketId={ticketId} />;
  return <StaffTicketPage ticketId={ticketId} workspace={owner === "admin" ? "admin" : "support"} />;
}
