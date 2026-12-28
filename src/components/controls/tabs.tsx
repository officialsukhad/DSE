"use client";

import { useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import {
  Tab,
  TabList,
  TabListStateContext,
  TabPanel,
  Tabs as AriaTabs,
  type TabsProps as AriaTabsProps,
} from "react-aria-components";
import { StillArriving } from "../states/in-order";
import focus from "./focus.module.css";
import styles from "./tabs.module.css";

/** The panels are drawn a moment after the tabs. Until then a page has to know that something will stand here. */
const PanelsArriving = () => (useContext(TabListStateContext)?.selectedKey == null ? <StillArriving /> : null);

type TabItem = { id: string; label: string; content: ReactNode; isDisabled?: boolean };

type TabsProps = Pick<AriaTabsProps, "selectedKey" | "defaultSelectedKey" | "onSelectionChange"> & {
  /** Names the group for assistive technology. */
  label: string;
  items: readonly TabItem[];
};

/** Sits behind the selected tab. Decorative, so selection never depends on it. */
function Pill() {
  const selectedKey = useContext(TabListStateContext)?.selectedKey;
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const pill = ref.current;
    const strip = pill?.parentElement;
    if (!pill || !strip) return;

    const place = (animate: boolean) => {
      const tab = strip.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      pill.hidden = !tab;
      if (!tab) return;
      const left = tab.offsetLeft;
      const previous = pill.style.getPropertyValue("--pill-left");
      if (animate && previous) pill.dataset.moving = parseFloat(previous) < left ? "right" : "left";
      else delete pill.dataset.moving;
      pill.style.setProperty("--pill-left", `${left}px`);
      pill.style.setProperty("--pill-right", `${strip.clientWidth - left - tab.offsetWidth}px`);
    };

    place(true);
    // A language or font change moves the tabs without changing the selection.
    let width = strip.clientWidth;
    const observer = new ResizeObserver(() => {
      if (strip.clientWidth === width) return;
      width = strip.clientWidth;
      place(false);
    });
    observer.observe(strip);
    return () => observer.disconnect();
  }, [selectedKey]);

  return <span ref={ref} className={styles.pill} aria-hidden="true" hidden />;
}

/** U04. Arrow keys move between tabs, and the selected pill glides to its new place. */
export function Tabs({ label, items, ...props }: TabsProps) {
  return (
    <AriaTabs {...props}>
      <div className={styles.scroller}>
        <div className={styles.strip}>
          <Pill />
          <TabList aria-label={label} className={styles.list!}>
            {items.map(({ id, label: text, isDisabled = false }) => (
              <Tab key={id} id={id} isDisabled={isDisabled} className={`${styles.tab} ${focus.ring}`}>
                {text}
              </Tab>
            ))}
          </TabList>
        </div>
      </div>
      <PanelsArriving />
      {items.map(({ id, content }) => (
        <TabPanel key={id} id={id} className={`${styles.panel} ${focus.ring}`}>
          {content}
        </TabPanel>
      ))}
    </AriaTabs>
  );
}
