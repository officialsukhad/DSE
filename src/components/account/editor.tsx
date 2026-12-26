"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../controls/button";
import { openEditor, secondStepSetup, sentCode } from "../identity/drafts";
import { useStore } from "../identity/store";
import { Section } from "./section";

type EditorProps = {
  /** Unique on the page. The open one stays open when the language changes. */
  id: string;
  title: string;
  intro?: string;
  editLabel: string;
  /** Prepares what the form starts with. */
  onOpen?: () => void;
  /** Reads what is saved again, because a lost reply may hide a change that worked. */
  onClosed?: () => Promise<void>;
  /** What is saved now. */
  view: ReactNode;
  /** The form. It closes itself with what to say, or without words when nothing was changed. */
  children: (close: (message?: string) => void) => ReactNode;
};

/** One part of the account that shows what is saved, and its form in the same place. Only one form is open at a time. */
export function Editor({ id, title, intro, editLabel, onOpen, onClosed, view, children }: EditorProps) {
  const t = useTranslations();
  const open = useStore(openEditor);
  const isOpen = open === id;
  const setup = useStore(secondStepSetup);
  // They are shown only once, so nothing here may remove them until the person says they are saved.
  const showsBackupCodes = open !== null && setup !== null && "backupCodes" in setup;
  const [message, setMessage] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const section = useRef<HTMLElement>(null);
  const wasOpen = useRef(isOpen);

  // The pressed button is replaced, so focus moves into the form and later back to the button.
  useEffect(() => {
    if (wasOpen.current === isOpen) return;
    wasOpen.current = isOpen;
    if (!isOpen && openEditor.get() !== null) return;
    section.current?.querySelector<HTMLElement>(isOpen ? "input, button" : "[data-edit] button")?.focus();
  }, [isOpen]);

  const show = (editor: string | null) => {
    sentCode.reset();
    secondStepSetup.reset();
    openEditor.set(editor);
  };
  const close = async (said = "") => {
    show(null);
    setIsRefreshing(true);
    await onClosed?.();
    setIsRefreshing(false);
    setMessage(said);
  };
  return (
    <Section ref={section} title={title} {...(intro && { intro })}>
      {isOpen ? (
        <>
          {children((said) => void close(said))}
          {!showsBackupCodes && (
            <div>
              <Button onPress={() => void close()}>{t("action.close")}</Button>
            </div>
          )}
        </>
      ) : (
        <>
          {/* What was saved before must not show beside "Saved". */}
          <div style={{ visibility: isRefreshing ? "hidden" : "visible" }}>{view}</div>
          <div data-edit="">
            <Button
              variant="outline"
              isDisabled={showsBackupCodes}
              onPress={() => {
                setMessage("");
                onOpen?.();
                show(id);
              }}
            >
              {editLabel}
            </Button>
          </div>
        </>
      )}
      <p role="status">{message}</p>
    </Section>
  );
}
