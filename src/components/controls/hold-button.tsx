"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { Button } from "./button";
import styles from "./hold-button.module.css";

const holdMilliseconds = 1200;
const hasStillness = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

type HoldButtonProps = {
  /** What happens, such as "Hold to delete". */
  label: string;
  /** Names the thing as well, where several of these stand on one page. */
  accessibleLabel?: string;
  question: string;
  yes: string;
  no: string;
  onConfirm: () => void;
  isBusy?: boolean;
  isDisabled?: boolean;
};

/**
 * U02. Holding it down confirms. Letting go, leaving it, or a cancelled touch drains it again.
 * A short press, the keyboard, a screen reader and reduced motion get a question in a dialog instead.
 */
export function HoldButton({ label, accessibleLabel, question, yes, no, onConfirm, isBusy = false, isDisabled = false }: HoldButtonProps) {
  const [isHolding, setIsHolding] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The press that ends a full hold is no short press. */
  const wasHeld = useRef(false);
  const drain = () => {
    clearTimeout(timer.current);
    setIsHolding(false);
  };
  useEffect(() => {
    window.addEventListener("blur", drain);
    return () => {
      window.removeEventListener("blur", drain);
      clearTimeout(timer.current);
    };
  }, []);
  return (
    <>
      <Button
        variant="outline"
        {...(accessibleLabel && { "aria-label": accessibleLabel })}
        isBusy={isBusy}
        isDisabled={isDisabled}
        onBlur={drain}
        onPressStart={({ pointerType }) => {
          wasHeld.current = false;
          if (isBusy || pointerType === "keyboard" || pointerType === "virtual" || hasStillness()) return;
          setIsHolding(true);
          timer.current = setTimeout(() => {
            wasHeld.current = true;
            setIsHolding(false);
            onConfirm();
          }, holdMilliseconds);
        }}
        onPressEnd={drain}
        onPress={() => {
          if (!wasHeld.current && !isBusy) setIsAsking(true);
        }}
      >
        <span className={styles.label} data-holding={isHolding || undefined} style={{ "--hold": `${holdMilliseconds}ms` } as React.CSSProperties}>
          {label}
        </span>
      </Button>
      <ModalOverlay isOpen={isAsking} onOpenChange={setIsAsking} isDismissable className={styles.overlay!}>
        <Modal className={styles.modal!}>
          <Dialog role="alertdialog" className={styles.dialog!}>
            <Heading slot="title" level={2}>
              {question}
            </Heading>
            <div className={styles.buttons}>
              <Button autoFocus variant="primary" onPress={() => setIsAsking(false)}>
                {no}
              </Button>
              <Button
                variant="outline"
                onPress={() => {
                  setIsAsking(false);
                  onConfirm();
                }}
              >
                {yes}
              </Button>
            </div>
          </Dialog>
        </Modal>
      </ModalOverlay>
    </>
  );
}
