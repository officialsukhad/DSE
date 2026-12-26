import { useEffect, useRef, useState } from "react";

/** Long enough for a slow connection. The page stays if the student stops the browser, or if nothing answers. */
const givesUpAfter = 15_000;

/**
 * Opens the payment company's page. The browser can bring this page back exactly as it was left,
 * so `onReturn` is called then, because the order may have moved on. It is also called if the page never opened.
 */
export function usePaymentPage(onReturn: () => void) {
  const [isLeaving, setIsLeaving] = useState(false);
  const latest = useRef(onReturn);
  useEffect(() => {
    latest.current = onReturn;
  });
  useEffect(() => {
    const check = ({ persisted }: PageTransitionEvent) => {
      if (!persisted) return;
      setIsLeaving(false);
      latest.current();
    };
    window.addEventListener("pageshow", check);
    return () => window.removeEventListener("pageshow", check);
  }, []);
  useEffect(() => {
    if (!isLeaving) return;
    const timer = setTimeout(() => {
      setIsLeaving(false);
      latest.current();
    }, givesUpAfter);
    return () => clearTimeout(timer);
  }, [isLeaving]);
  return {
    isLeaving,
    open: (url: string) => {
      setIsLeaving(true);
      location.assign(url);
    },
  };
}
