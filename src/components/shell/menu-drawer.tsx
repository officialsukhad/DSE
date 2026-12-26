"use client";

import { useState } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import { Button } from "../controls/button";
import styles from "./menu-drawer.module.css";
import type { MenuGroup } from "./menu-entries";
import { MenuList } from "./menu-list";

type MenuDrawerProps = {
  groups: readonly MenuGroup[];
  labels: { title: string; open: string; close: string };
};

/** The menu on narrow screens. Focus stays inside while it is open, then returns to the button. */
export function MenuDrawer({ groups, labels }: MenuDrawerProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button aria-label={labels.open} aria-expanded={isOpen} onPress={() => setIsOpen(true)}>
        <LineIcon d="M3 6h18M3 12h18M3 18h18" />
      </Button>
      <ModalOverlay isOpen={isOpen} onOpenChange={setIsOpen} isDismissable className={styles.overlay!}>
        <Modal className={styles.drawer!}>
          <Dialog aria-label={labels.title} className={styles.dialog!}>
            <Button aria-label={labels.close} onPress={() => setIsOpen(false)}>
              <LineIcon d="M5 5l14 14M19 5 5 19" />
            </Button>
            <nav aria-label={labels.title}>
              <MenuList groups={groups} layout="column" onNavigate={() => setIsOpen(false)} />
            </nav>
          </Dialog>
        </Modal>
      </ModalOverlay>
    </>
  );
}

function LineIcon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d={d} strokeWidth={1.8} strokeLinecap="round" />
    </svg>
  );
}
