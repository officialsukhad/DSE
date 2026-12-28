import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { legalPageKeys } from "../../contracts/publishing";
import { destinationPath, linkedPagePath, signedInWorkspaces, type SignedInWorkspace } from "../../contracts/routes";
import { locales, type Locale } from "../../i18n/locales";
import { HeaderSearch } from "../catalogue/header-search";
import { HelpChat } from "../help/help-chat";
import { MaintenanceNotice } from "../system/maintenance-notice";
import { AccountMenu } from "./account-menu";
import { builtDestinations } from "./built-destinations";
import { FocusOnNavigation } from "./focus-on-navigation";
import { LanguageSwitch } from "./language-switch";
import { menuEntries } from "./menu-entries";
import { PublicMenuDrawer, PublicMenuList } from "./public-menu";
import { SiteFooter } from "./site-footer";
import styles from "./site-shell.module.css";

const mainId = "main";
const languageNames = { en: "en", "zh-HK": "zhHK" } as const;

/** The header, menu and footer around every public page. */
export async function SiteShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  const messages = await getMessages({ locale });
  const { a11y, account, action, brand, buying, error, form, helpChat, identity, maintenance, nav, navGroup, site, state, wishlist } = messages;
  const t = await getTranslations({ locale });
  const home = destinationPath(locale, "public", "home");
  const groups = menuEntries(locale, messages, "public", builtDestinations.public ?? []);
  const other = locales.find((candidate) => candidate !== locale)!;
  const workspaces = Object.fromEntries(
    signedInWorkspaces.map((workspace) => [
      workspace,
      {
        label: t("workspacePage.open", { workspace: messages.workspace[workspace] }),
        href: destinationPath(locale, workspace, "home"),
      },
    ]),
  ) as Record<SignedInWorkspace, { label: string; href: string }>;

  const entry = (key: "courses" | "digitalNotes" | "mockTests" | "ourTutors" | "insights" | "about" | "contact") => ({
    label: nav[key],
    href: destinationPath(locale, "public", key),
  });

  const { courses, digitalNotes, mockTests, ourTutors, insights, about, contact } = nav;
  const links = { courses, digitalNotes, mockTests, ourTutors, insights, about, contact, help: site.helpTitle };

  return (
    <>
      <a href={`#${mainId}`} className={styles.skip}>
        {a11y.skipToContent}
      </a>
      <NextIntlClientProvider locale={locale} messages={{ maintenance }}>
        <MaintenanceNotice />
      </NextIntlClientProvider>
      <header>
        <div className={styles.strip}>
          <NextIntlClientProvider locale={locale} messages={{ a11y, action, error, form, helpChat, state }}>
            <HelpChat />
          </NextIntlClientProvider>
          <LanguageSwitch
            to={other}
            name={messages.locale[languageNames[other]]}
            className={styles.language!}
          />
        </div>
        <div className={styles.bar}>
          <div className={styles.drawerButton}>
            <PublicMenuDrawer
              groups={groups}
              links={links}
              labels={{ title: a11y.mainNavigation, open: a11y.openMenu, close: a11y.closeMenu }}
            />
          </div>
          <Link href={home} className={styles.brand}>
            <Image src="/logo.png" alt={brand.name} width={132} height={77} loading="eager" />
          </Link>
          <nav aria-label={a11y.mainNavigation} className={styles.navigation}>
            <PublicMenuList groups={groups} links={links} />
          </nav>
          <HeaderSearch />
          <AccountMenu
            home={home}
            signIn={linkedPagePath(locale, "signIn")}
            account={linkedPagePath(locale, "account")}
            security={linkedPagePath(locale, "accountSecurity")}
            wishlist={linkedPagePath(locale, "wishlist")}
            workspaces={workspaces}
            labels={{
              account: navGroup.account,
              myAccount: account.title,
              security: account.securityTitle,
              wishlist: wishlist.title,
              signIn: action.signIn,
              signOut: action.signOut,
              signOutFailed: identity.signOutFailed,
              continueSignIn: identity.continueSignIn,
            }}
          />
        </div>
      </header>
      <main id={mainId} tabIndex={-1} className={styles.main}>
        {children}
      </main>
      <SiteFooter
        name={brand.name}
        tagline={brand.tagline}
        seller={buying.seller}
        links={links}
        columns={[
          { title: site.footerCourses, holds: "courses", links: [entry("courses"), entry("digitalNotes"), entry("mockTests")] },
          {
            title: site.footerAbout,
            holds: "others",
            links: [entry("ourTutors"), entry("insights"), { ...entry("about"), needs: ["about"] }, { ...entry("contact"), needs: ["contact"] }],
          },
          {
            title: site.footerHelp,
            links: [
              { label: site.helpTitle, href: linkedPagePath(locale, "help") },
              { label: site.policiesTitle, href: linkedPagePath(locale, "policies"), needs: legalPageKeys },
              { label: messages.systemStatus.title, href: linkedPagePath(locale, "systemStatus") },
            ],
          },
        ]}
      />
      <FocusOnNavigation mainId={mainId} />
    </>
  );
}
