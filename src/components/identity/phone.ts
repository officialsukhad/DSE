import type { Locale } from "../../i18n/locales";

/** Shown first, in this order. The rest follow by name. */
const commonRegions = ["HK", "MO", "CN", "TW", "GB", "CA", "AU", "US", "SG"];

/** Calling codes, from ITU-T E.164. Names come from the browser. */
const callingCodes: Readonly<Record<string, string>> = Object.fromEntries(
  `HK852 MO853 CN86 TW886 GB44 CA1 AU61 US1 SG65
  AD376 AE971 AF93 AG1268 AI1264 AL355 AM374 AO244 AR54 AS1684 AT43 AW297 AX358 AZ994
  BA387 BB1246 BD880 BE32 BF226 BG359 BH973 BI257 BJ229 BL590 BM1441 BN673 BO591 BQ599 BR55 BS1242 BT975 BW267 BY375 BZ501
  CC61 CD243 CF236 CG242 CH41 CI225 CK682 CL56 CM237 CO57 CR506 CU53 CV238 CW599 CX61 CY357 CZ420
  DE49 DJ253 DK45 DM1767 DO1809 DZ213 EC593 EE372 EG20 ER291 ES34 ET251
  FI358 FJ679 FK500 FM691 FO298 FR33 GA241 GD1473 GE995 GF594 GG44 GH233 GI350 GL299 GM220 GN224 GP590 GQ240 GR30 GT502 GU1671 GW245 GY592
  HN504 HR385 HT509 HU36 ID62 IE353 IL972 IM44 IN91 IO246 IQ964 IR98 IS354 IT39 JE44 JM1876 JO962 JP81
  KE254 KG996 KH855 KI686 KM269 KN1869 KP850 KR82 KW965 KY1345 KZ7 LA856 LB961 LC1758 LI423 LK94 LR231 LS266 LT370 LU352 LV371 LY218
  MA212 MC377 MD373 ME382 MF590 MG261 MH692 MK389 ML223 MM95 MN976 MP1670 MQ596 MR222 MS1664 MT356 MU230 MV960 MW265 MX52 MY60 MZ258
  NA264 NC687 NE227 NF672 NG234 NI505 NL31 NO47 NP977 NR674 NU683 NZ64 OM968
  PA507 PE51 PF689 PG675 PH63 PK92 PL48 PM508 PR1787 PS970 PT351 PW680 PY595 QA974 RE262 RO40 RS381 RU7 RW250
  SA966 SB677 SC248 SD249 SE46 SH290 SI386 SJ47 SK421 SL232 SM378 SN221 SO252 SR597 SS211 ST239 SV503 SX1721 SY963 SZ268
  TC1649 TD235 TG228 TH66 TJ992 TK690 TL670 TM993 TN216 TO676 TR90 TT1868 TV688 TZ255
  UA380 UG256 UY598 UZ998 VA39 VC1784 VE58 VG1284 VI1340 VN84 VU678 WF681 WS685 XK383 YE967 YT262 ZA27 ZM260 ZW263`
    .split(/\s+/)
    .map((entry) => [entry.slice(0, 2), entry.slice(2)]),
);

/** Numbers here keep a first 0 when called from abroad. Elsewhere it is only for calls inside the country. */
const keepsZero = new Set(["225", "241", "242", "378", "39"]);

export function phoneRegions(locale: Locale): { id: string; label: string }[] {
  const names = new Intl.DisplayNames(locale, { type: "region" });
  const { compare } = new Intl.Collator(locale);
  const option = (id: string) => ({ id, label: `${names.of(id) ?? id} (+${callingCodes[id]})` });
  const others = Object.keys(callingCodes).filter((id) => !commonRegions.includes(id));
  return [...commonRegions.map(option), ...others.map(option).sort((a, b) => compare(a.label, b.label))];
}

/** The country and number to show for a saved international number. */
export function splitPhone(phone: string): { phoneRegion: string; phoneNumber: string } {
  const ids = [...new Set([...commonRegions, ...Object.keys(callingCodes)])];
  const matches = ids.filter((id) => phone.startsWith(`+${callingCodes[id]}`));
  // The longest code wins, because Jamaica's 1876 also starts with the 1 of Canada.
  const phoneRegion = matches.sort((a, b) => callingCodes[b]!.length - callingCodes[a]!.length)[0];
  if (!phoneRegion) return { phoneRegion: "HK", phoneNumber: phone };
  return { phoneRegion, phoneNumber: phone.slice(callingCodes[phoneRegion]!.length + 1) };
}

/**
 * One international number, such as `+85200000000`, from what was typed.
 * It only removes what people add to a number. The server decides whether the number can exist.
 */
export function internationalPhone(region: string, typed: string): string {
  const number = typed.normalize("NFKC").replace(/[\s().\-‐-―/]/g, "");
  if (number === "") return "";
  // No calling code starts with 0, so "00" and another 0 is not an international number.
  if (/^(\+|00[1-9])/.test(number)) return number.replace(/^(\+|00)/, "+");
  const code = callingCodes[region] ?? "";
  return `+${code}${withoutPrefix(code, number)}`;
}

function withoutPrefix(code: string, number: string): string {
  if (code === "852" || code === "853") {
    return number.length === 11 && number.startsWith(code) ? number.slice(3) : number;
  }
  if (code === "7" && number.length === 11 && /^[78]/.test(number)) return number.slice(1);
  if (code.startsWith("1")) {
    const digits = number.length === 11 && number.startsWith("1") ? number.slice(1) : number;
    // Caribbean numbers are often typed with their area code, which is part of the calling code here.
    const area = code.slice(1);
    return area && digits.length === 10 && digits.startsWith(area) ? digits.slice(3) : digits;
  }
  return keepsZero.has(code) ? number : number.replace(/^0/, "");
}

/** Hong Kong and Macau numbers have eight digits, so a slip can be caught before a message is paid for. */
export function isPlausiblePhone(phone: string): boolean {
  return !/^\+85[23]/.test(phone) || /^\+85[23]\d{8}$/.test(phone);
}
