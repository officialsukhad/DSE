/** What someone typed or pasted, as the server takes it: line breaks stay, a tab becomes a space, other control characters go. */
export const cleanWords = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[^\P{Cc}\n]|\p{Cs}/gu, "")
    .trim();
