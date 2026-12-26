# Hong Kong rollout checklist

Checked on 26 December 2026 against `staging` at `3676ec1`, from the 65 checks in the PDF that Eshan sent. This is a developer's reading, not legal advice. The copy we received had every answer box empty, so it changed no decision. [decisions.md](decisions.md) holds the client's answers.

"Met" means that the code or its tests show it, or the handoff says so. It does not mean that a lawyer agrees.

| State | Checks | Meaning |
| --- | --- | --- |
| Met | 10 | Nothing to do now |
| Done here | 4 | Fixed or written in this change |
| Partly met | 15 | Some of it is in place, and the row says what is missing |
| Client | 14 | Waits for an answer or a paper from the client |
| Outside advice | 9 | Waits for the Education Bureau or a lawyer |
| Sukhad | 4 | Server or data work |
| Later stage | 9 | Before that feature is switched on |

## A Seller and school status

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| A1 | Classify the teaching | Outside advice | Online only (decision 31). Our only source that online teaching need not register is a 2006 reply about homework help. The Education Bureau should confirm it in writing, with the largest live class size. |
| A2 | School registration route | Outside advice | Only if A1 says that we are a school. |
| A3 | Business registration | Client | We need the legal name, type of business, and registration number. |
| A4 | Company name on the site, emails and receipts | Client | The footer, course page, checkout, receipts and emails all read one setting, `RECEIPT_ISSUER`. Needs the client's name and address before the first course is published. |
| A5 | School advertising | Met | No page claims registration. Search engines are kept out until launch. |

## B Registration forms

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| B1 | Notice where details are given | Partly met | **Done here** for registration and the parent contact. The checkout, tickets and the page for a missing name or phone still need one. |
| B2 | Who answers requests | Client | The account page now says how to ask. The person, address and email are missing. |
| B3 | Only necessary details | Met | Name and phone are asked once (decision 6). The client keeps the phone required but unverified, so write down why it is needed. |
| B4 | Other people's details | Done here | The parent contact is optional, and the student is asked to tell the parent first. A parent can ask for removal through support. |
| B5 | Cookies and addresses | Met | Read in the code: two cookies, no network address stored or logged by us, and recent courses **and searches** kept in the browser. We also keep the browser and system of each signed-in device, and for a short time a keyed hash made from the network, to limit guesses. The privacy policy must say all of this. Check the hosted site again. |

## C Accounts and cloud data

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| C1 | Supplier terms | Client | Whoever owns the Neon, Cloudflare, Brevo and payment accounts accepts and keeps their data terms. |
| C2 | Data outside Hong Kong | Partly met | The database is planned in Singapore, and the registration page says that some suppliers are abroad. Backup and support locations are not written down. |
| C3 | Staff access | Partly met | Tested for S02 and for S04 slices 1 to 3. The server for the staff pages of orders, refunds and tickets comes in slices 4 to 6, and recordings in S05. |
| C4 | Lost email | Client | Decision 29. Closed until rules exist, which is safe. |
| C5 | Made-up data and restore test | Sukhad | Previews use made-up data only. No restore has been tried on hosting. |

## D Minors and parents

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| D1 | Under-18 purchases | Outside advice | Decision 20 lets them buy. An order may not be binding, so expect to refund one that is challenged. |
| D2 | Words a young reader understands | Partly met | The notice is short and in plain words. Nobody young has tried it yet. |
| D3 | A call is not proof | Met | Safeguards are in "Parent contact" in the S02 web contract. Staff need training. |
| D4 | Requests by a legal guardian | Done here | Steps are in [privacy-and-incidents.md](privacy-and-incidents.md). |
| D5 | Who must report child abuse | Outside advice | It depends on A1 and on each tutor's profession. |

## E Privacy requests

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| E1 | Clock and record | Partly met | Steps written. The person is not named. |
| E2 | A copy within 40 days | Sukhad | Steps written. No command collects one person's data. |
| E3 | Corrections | Partly met | People correct their own details. Steps written for the rest. |
| E4 | Delays and refusals | Partly met | Steps written. Letter templates are not. |
| E5 | Record of refusals for 4 years | Partly met | Steps written. The restricted list is not set up. |

## F Deletion and incidents

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| F1 | How long each kind is kept | Client | Decision 15 keeps student work until staff delete it. The law says no longer than necessary, so we still suggest a yearly review. |
| F2 | Closing an account | Sukhad | **Needed before registration opens**, because the account page says that people can ask for this. No page or command closes any account yet. One with an order or course access cannot be deleted at all, by design, so it needs a way to remove the rest and keep the payment records. |
| F3 | Deletion in backups and suppliers | Sukhad | Not designed yet. |
| F4 | Plan for a leak | Done here | Steps written. Name the lead, and practise once. |
| F5 | New law on reporting leaks | Outside advice | The checklist is out of date here. A 48-hour duty has since been proposed, and is not law yet. |

## G The offer

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| G1 | True claims | Partly met | No invented reviews or results in the app. Each course needs its own check when written. |
| G2 | Seller's name and address beside a price | Client | Built, and waits for the same setting as A4. A post office box is not enough. |
| G3 | Terms before paying | Met | Price, access, class dates and the refund policy are shown before paying. |
| G4 | No false pressure | Met | Places left come from the server. There is no countdown. |
| G5 | Sell only what can be delivered | Partly met | Full and closed classes cannot be bought. Tutor and marking capacity is the client's to check. |

## H School fee rules, only if A1 says that we are a school

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| H1 | Course leaflet | Outside advice | Waits for A1. |
| H2 | Monthly fees | Outside advice | Waits for A1. A yes would not fit our one-off prices. |
| H3 | Receipt format | Outside advice | Waits for A1. |
| H4 | Refund when a course stops | Client | Not our duty unless we are a school, but we suggest the same rule. Decision 12, point 3. |
| H5 | Who may ask for a refund | Client | Only the student's account can. Someone who cannot sign in needs another way. |

## I Refund terms

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| I1 | The 7-day rule is an extra | Partly met | The draft terms say that legal rights stay. The refund text should say it too, for a course that was not delivered or not as described. |
| I2 | Exact 7 days and half | Client | The start of the 7 days is open. "Half" can be measured only after S05. |
| I3 | No unfair terms | Outside advice | Have the final texts read by a Hong Kong lawyer. |
| I4 | Notice of changes | Client | Decision 30. A new use of personal data needs consent first, and a new policy text is not consent. |
| I5 | Keep the terms of each order | Partly met | An order keeps the version number, and the server gives its student that exact text. The order page needs a link to it. |

## J Payments and records

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| J1 | Each way to pay | Client | Decision 8. No payment company yet. |
| J2 | Payer and student apart | Met | A parent can pay, and gets no access. Test again with the real company. |
| J3 | 7 years of records | Met | Orders cannot be deleted with an account. Finance checks the sums against the bank. |
| J4 | Tax and receipt | Partly met | No tax line. The seller's details wait for the client (A4). |
| J5 | Refund approval | Client | Decision 28. A second person above HK$1,000 is our suggestion, not a law. |

## K Teaching

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| K1 | Who owns the code and courses | Client | Needs written agreements with the developers and tutors. Decision 3. |
| K2 | Exam papers and student work | Later stage | S05 to S07. Record the rights to each paper and video before upload. |
| K3 | Recordings | Later stage | S11. Tell the class before recording, and show the tutor only if that is enough. |
| K4 | Essays and marks | Later stage | S07. The student only (decision 13). |
| K5 | Reporting route | Partly met | A route for every tutor is written. Name a contact and train tutors before teaching. |

## L Marketing messages

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| L1 | Permission | Done here | The choice is separate and off. It now says what we use and what for. |
| L2 | Proof of the choice | Met | We keep the answer, the time, which text was shown and in which language. The rows from before this change have no text. |
| L3 | Sender details | Later stage | Before the first campaign, in S13. |
| L4 | Unsubscribe link | Later stage | Before the first campaign, in S13. It must work signed out. |
| L5 | Young recipients | Met | Nothing is sent now, and the parent contact is never used for news. |

## M Later features

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| M1 | Accessibility | Partly met | Automated checks run on the pages. Nobody has used a screen reader on them yet. |
| M2 | Public thread | Later stage | S09. |
| M3 | Daily game | Later stage | S10. |
| M4 | AI | Later stage | Off until decision 17. |
| M5 | Gifts and schools | Later stage | End of S04. Keep them for a named course, never as money to spend. |

## What we checked in the sources

| Point | Source | Result |
| --- | --- | --- |
| Registering as a school | [Government reply, July 2025](https://www.info.gov.hk/gia/general/202507/23/P2025072300277.htm) | 20 people in a day or 8 at once, "by any means". It does not mention online courses. |
| Seller's identity beside an offer | [Customs guidelines](https://www.customs.gov.hk/hcms/filemanager/en/content_9/Enforcement_Guidelines_en.pdf), paragraph 3.21 | Name and usual place of business, and not a post office box |
| Company name | [Companies Registry](https://www.cr.gov.hk/en/faq/companies-ordinance/disclose-company-name-liability.htm) | On the website, business letters, invoices and receipts. The English or the Chinese name is enough. |
| Telling people about their data, and 40 days | [CLIC](https://www.clic.org.hk/en/topics/personalDataPrivacy/6_data_protection_principles) | Confirmed |
| Reporting child abuse | [Government, January 2026](https://www.info.gov.hk/gia/general/202601/20/P2026011900499.htm) | In force since 20 January 2026 |
| Reporting a data leak | [CMS, December 2026](https://cms.law/en/hkg/legal-updates/hong-kong-proposes-data-privacy-overhaul) | Proposed, 48 hours, not law |

**Not confirmed:** the Privacy Commissioner's own pages came back empty from here. So the rules on marketing consent (L1, L2), the record of refusals (E5) and the exact timing of notices (B1, B2) rest on the PDF alone. The rows without a source here were not checked again either.
