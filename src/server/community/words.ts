import "server-only";

/** Finds what strangers could use to reach a student outside the site. A wrong find only makes a post wait for a moderator. */

const email = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/u;
const messenger =
  /whats\s?app|we\s?chat|telegram|snap\s?chat|insta(?:gram)?\b|messenger|discord|\big\s*[:@]|\bmy\s+ig\b|\bline\s?id\b|(?:on|my|add)\s+signal\b|微信|威信|薇信|電報|加我\s*(?:ig|line)|我(?:的|個)\s*ig/iu;
const address = /https?:\/\/|\bwww\./giu;
const mostAddresses = 2;

const phone = /\+?\d(?:[ .\-()]{0,2}\d){7,14}/gu;
/** Eight digits like a Hong Kong number, or more after a plus sign, also with spaces or dashes in between. */
function hasPhone(text: string): boolean {
  return (text.match(phone) ?? []).some((found) => {
    const digits = found.replace(/\D/gu, "");
    if (found.startsWith("+")) return true;
    const own = digits.length === 11 && digits.startsWith("852") ? digits.slice(3) : digits;
    return /^[2-9]\d{7}$/u.test(own) && !isDates(own);
  });
}

/** Two years, or one day, such as 2027-2028 and 2027-01-05. */
const isDates = (digits: string) => /^20\d\d(?:20\d\d|(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))$/u.test(digits);

/** Without the ways of writing that only look different, such as wide digits and signs that nobody sees. */
const plain = (text: string) => text.normalize("NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "");

export function hasContactDetails(typed: string): boolean {
  const text = plain(typed);
  return email.test(text) || messenger.test(text) || hasPhone(text) || (text.match(address) ?? []).length > mostAddresses;
}

/** For what goes to a company: without email addresses and phone numbers. Other text stays exactly as it was typed. */
export function withoutContactDetails(typed: string): string {
  const text = plain(typed);
  if (!email.test(text) && !hasPhone(text)) return typed;
  return text.replace(new RegExp(email, "gu"), "[…]").replace(phone, (found) => (hasPhone(found) ? "[…]" : found));
}

const ours = /dse\W*celestial|admin|moderator|official|support|staff|tutor|teacher|管理員|管理员|官方|客服|導師|导师|老師|老师|版主|職員|职员/iu;

/** A name that others can read, and that cannot be taken for someone who works here. */
export function isGoodPseudonym(typed: string): boolean {
  const name = plain(typed);
  return /[\p{L}\p{N}]/u.test(name) && name === typed.normalize("NFKC") && !/[\u202A-\u202E\u2066-\u2069]/u.test(typed) && !ours.test(name) && !hasContactDetails(name);
}
