import { useEffect, useRef, useState } from "react";

const settleMilliseconds = 300;

/**
 * Text that is searched for shortly after the person stops typing (E02).
 * While Chinese is being composed nothing is searched, because the letters typed on the way are not the word.
 */
export function useTypedSearch(initial: string, onSettled: (text: string) => void) {
  const [value, setValue] = useState(initial);
  const isComposing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const report = useRef(onSettled);
  useEffect(() => {
    report.current = onSettled;
  }, [onSettled]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const settle = (text: string, delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => report.current(text.trim()), delay);
  };
  return {
    value,
    /** Shows this without searching for it. */
    show: setValue,
    /** Shows and searches for this at once, such as a recent search. */
    searchNow(text: string) {
      setValue(text);
      settle(text, 0);
    },
    isComposing: () => isComposing.current,
    fieldProps: {
      value,
      onChange(text: string) {
        setValue(text);
        if (!isComposing.current) settle(text, settleMilliseconds);
      },
      onCompositionStart() {
        isComposing.current = true;
        clearTimeout(timer.current);
      },
      onCompositionEnd(event: { currentTarget: EventTarget; target: EventTarget }) {
        isComposing.current = false;
        settle((event.target as HTMLInputElement).value, settleMilliseconds);
      },
    },
  };
}

/** One Chinese character is a word. One letter would match almost everything. */
export const isWorthSearching = (text: string) => [...text].length > 1 || /\p{Script=Han}/u.test(text);
export const maximumSearchLength = 100;
