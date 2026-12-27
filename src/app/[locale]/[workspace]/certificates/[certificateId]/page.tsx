import type { Locale } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { CertificatePage } from "../../../../../components/certificates/certificate-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; certificateId: string }> };

export const generateMetadata = titledAs("certificates");

const paperWording = async (locale: Locale) => (await getMessages({ locale })).certificates.paper;

export default async function Page({ params }: Props) {
  const { locale, workspace, certificateId } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  const wording = { en: await paperWording("en"), "zh-HK": await paperWording("zh-HK") };
  return <CertificatePage certificateId={certificateId} wording={wording} />;
}
