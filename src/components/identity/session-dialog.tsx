"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import { destinationPath } from "../../contracts/routes";
import { Button } from "../controls/button";
import { ProfileSteps } from "./complete-profile-page";
import { clearDrafts, createSignInDrafts, SignInDrafts } from "./drafts";
import { placeFor } from "./place";
import { useResource, viewerResource } from "./resource";
import styles from "./session-dialog.module.css";
import { isReady, pageOwner } from "./session-return";
import { SignInSteps } from "./sign-in-page";
import { useStore } from "./store";

/** Signing in again on top of a page whose session ended. The page stays under it, hidden, with what was typed. */
export function SessionDialog() {
  const t = useTranslations();
  const locale = useLocale();
  const owner = useStore(pageOwner);
  const { data, failure } = useResource(viewerResource);
  const [drafts] = useState(createSignInDrafts);
  const setup = useStore(drafts.secondStepSetup);

  const viewer = data?.viewer ?? null;
  const hasBackupCodes = setup !== null && "backupCodes" in setup;
  const isOpen = owner !== null && data !== null && (!isReady(viewer) || hasBackupCodes);
  const isOther = owner !== null && isReady(viewer) && viewer.id !== owner.id && !hasBackupCodes;

  useEffect(() => {
    if (!isOpen) for (const draft of Object.values(drafts)) draft.reset();
  }, [isOpen, drafts]);
  useEffect(() => {
    // What the owner typed must never reach another person's account.
    if (isOther) location.reload();
  }, [isOther]);

  const leave = () => {
    clearDrafts();
    location.assign(destinationPath(locale, "public", "home"));
  };
  const steps = { viewer, failure, isLoading: false, leave: null };
  return (
    <ModalOverlay isOpen={isOpen} isKeyboardDismissDisabled className={styles.overlay!}>
      <Modal className={styles.modal!}>
        <Dialog aria-label={t("error.unauthenticated.title")} className={styles.dialog!}>
          <SignInDrafts value={drafts}>
            <p role="status" className={styles.notice}>
              <strong>{t("error.unauthenticated.title")}</strong>
              <br />
              {t("error.unauthenticated.message")}
            </p>
            {hasBackupCodes || placeFor(viewer, locale, null).page === "signIn" ? (
              <SignInSteps {...steps} />
            ) : (
              <ProfileSteps {...steps} />
            )}
            {!hasBackupCodes && <Button onPress={leave}>{t("identity.leaveUnsaved")}</Button>}
          </SignInDrafts>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
