import { getMessages, getTranslations } from "next-intl/server";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { destinationPath, linkedPagePath, signedInWorkspaces, type SignedInWorkspace } from "../../contracts/routes";
import { locales, type Locale } from "../../i18n/locales";
import { AccountMenu } from "./account-menu";
import { builtDestinations } from "./built-destinations";
import { FocusOnNavigation } from "./focus-on-navigation";
import { LanguageSwitch } from "./language-switch";
import { MenuDrawer } from "./menu-drawer";
import { menuEntries } from "./menu-entries";
import { MenuList } from "./menu-list";
import styles from "./site-shell.module.css";

const mainId = "main";
const languageNames = { en: "en", "zh-HK": "zhHK" } as const;

/** The header, menu and footer around every public page. */
export async function SiteShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  const messages = await getMessages({ locale });
  const { a11y, account, action, brand, identity, navGroup } = messages;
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

  return (
    <>
      <a href={`#${mainId}`} className={styles.skip}>
        {a11y.skipToContent}
      </a>
      <header>
        <div className={styles.strip}>
          <LanguageSwitch
            to={other}
            name={messages.locale[languageNames[other]]}
            className={styles.language!}
          />
        </div>
        <div className={styles.bar}>
          <div className={styles.drawerButton}>
            <MenuDrawer
              groups={groups}
              labels={{ title: a11y.mainNavigation, open: a11y.openMenu, close: a11y.closeMenu }}
            />
          </div>
          <Link href={home} className={styles.brand}>
            <Image src="/logo.png" alt={brand.name} width={132} height={77} loading="eager" />
          </Link>
          <nav aria-label={a11y.mainNavigation} className={styles.navigation}>
            <MenuList groups={groups} layout="row" />
          </nav>
          <AccountMenu
            home={home}
            signIn={linkedPagePath(locale, "signIn")}
            account={linkedPagePath(locale, "account")}
            security={linkedPagePath(locale, "accountSecurity")}
            workspaces={workspaces}
            labels={{
              account: navGroup.account,
              myAccount: account.title,
              security: account.securityTitle,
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
      <footer className={styles.footer}>
        <strong>{brand.name}</strong>
        <span>{brand.tagline}</span>
      </footer>
      <FocusOnNavigation mainId={mainId} />
    </>
  );
}
