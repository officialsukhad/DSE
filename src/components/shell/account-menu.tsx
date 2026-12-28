"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { SignedInWorkspace } from "../../contracts/routes";
import { clearRecent } from "../catalogue/recent";
import { Button } from "../controls/button";
import { Menu } from "../controls/menu";
import { callApi } from "../identity/api-client";
import { clearDrafts } from "../identity/drafts";
import { useResource, viewerResource } from "../identity/resource";
import { OwnLook } from "../preferences/own-look";
import styles from "./site-shell.module.css";

type AccountMenuProps = {
  home: string;
  signIn: string;
  account: string;
  security: string;
  /** For students only. */
  wishlist: string;
  /** The first page of every workspace. The menu lists only the person's own. */
  workspaces: Record<SignedInWorkspace, { label: string; href: string }>;
  labels: Record<"account" | "myAccount" | "security" | "wishlist" | "signIn" | "signOut" | "signOutFailed" | "continueSignIn", string>;
};

/** The person's own menu, or the way to sign in. It only decides what to show: the server checks every request. */
export function AccountMenu({ home, signIn, account, security, wishlist, workspaces, labels }: AccountMenuProps) {
  const { data, failure } = useResource(viewerResource);
  const [hasFailed, setHasFailed] = useState(false);
  const viewer = data?.viewer;

  // Another tab may have signed in or out, and the back button can show an old copy of the page.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible") void viewerResource.load();
    };
    const checkRestored = (event: PageTransitionEvent) => {
      if (event.persisted) check();
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", checkRestored);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", checkRestored);
    };
  }, []);

  const signOut = async () => {
    setHasFailed(false);
    const result = await callApi({ method: "POST", path: "/auth/sign-out" });
    if (!result.ok) return setHasFailed(true);
    clearDrafts();
    clearRecent();
    // A full load, so that nothing of this person stays in memory.
    location.assign(home);
  };

  return (
    <div className={styles.account}>
      {viewer && (
        <Menu
          trigger={
            <Button variant="outline">
              {!viewer.nextStep && <OwnLook />}
              <span className={styles.person}>{viewer.displayName ?? labels.account}</span>
            </Button>
          }
          items={[
            // The sign-in page sends each person on to the step they are at.
            ...(viewer.nextStep
              ? [{ id: "continue", label: labels.continueSignIn, href: signIn }]
              : [
                  ...viewer.workspaces.map((workspace) => ({ id: `workspace-${workspace}`, ...workspaces[workspace] })),
                  ...(viewer.workspaces.includes("student") ? [{ id: "wishlist", label: labels.wishlist, href: wishlist }] : []),
                  { id: "account", label: labels.myAccount, href: account },
                  { id: "security", label: labels.security, href: security },
                ]),
            { id: "signOut", label: labels.signOut, onAction: () => void signOut() },
          ]}
        />
      )}
      {(viewer === null || failure) && (
        <Link href={signIn} className={styles.signIn}>
          {labels.signIn}
        </Link>
      )}
      <span role="alert" className={styles.signOutFailed}>
        {hasFailed && labels.signOutFailed}
      </span>
    </div>
  );
}
