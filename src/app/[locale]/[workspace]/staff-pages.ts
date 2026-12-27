import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import type { Locale } from "next-intl";
import { notFound } from "next/navigation";
import { workspaceSegments, workspaceWithSegment, type SignedInWorkspace } from "../../../contracts/routes";
import type { Messages } from "../../../i18n/messages";

type Params = { locale: Locale; workspace: string };

/** The workspaces that have a page, for `generateStaticParams`. Any other address of it is not found. */
export const inWorkspaces = (...workspaces: SignedInWorkspace[]) =>
  workspaces.map((workspace) => ({ workspace: workspaceSegments[workspace] }));

/** The workspace of this address, or "not found" when it has no such page. */
export function requireWorkspace<Own extends SignedInWorkspace>(segment: string, ...workspaces: Own[]): Own {
  const workspace = workspaceWithSegment(segment);
  const own = workspaces.find((one) => one === workspace);
  if (!own) notFound();
  return own;
}

/** Titles the browser tab with the words of the menu entry. */
export const titledAs =
  (destination: keyof Messages["nav"]) =>
  async ({ params }: { params: Promise<Params> }): Promise<Metadata> => {
    const t = await getTranslations({ locale: (await params).locale, namespace: "nav" });
    return { title: t(destination) };
  };
