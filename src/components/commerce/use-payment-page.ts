import { useEffect, useRef, useState } from "react";

/**
 * Opens the payment company's page. The browser can bring this page back exactly as it was left,
 * so `onReturn` is called then, because the order may have moved on.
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
  return {
    isLeaving,
    open: (url: string) => {
      setIsLeaving(true);
      location.assign(url);
    },
  };
}
