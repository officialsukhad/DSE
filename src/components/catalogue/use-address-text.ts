import { useState } from "react";
import { useTypedSearch } from "./use-typed-search";

/**
 * A text field whose value also stands in the page's address. Typing changes the address once it settles.
 * Going back, or clearing the filters, changes the field. The address never replaces newer typing with its own echo.
 */
export function useAddressText(inAddress: string, write: (text: string) => void) {
  const [seen, setSeen] = useState(inAddress);
  const [written, setWritten] = useState(inAddress);
  const typed = useTypedSearch(inAddress, (text) => {
    setWritten(text);
    write(text);
  });
  if (seen !== inAddress) {
    setSeen(inAddress);
    if (inAddress !== written) {
      setWritten(inAddress);
      typed.show(inAddress);
    }
  }
  return typed;
}
