# Hong Kong rollout checklist

Checked on 26 December 2026 against `staging` at `3676ec1`, from the 65 checks in the PDF that Eshan sent. This is a developer's reading, not legal advice. The copy we received had every answer box empty. **Updated on 27 December 2026** with the answers that the client sent through Eshan. [decisions.md](decisions.md) holds every decision. **Rows C3, E2, E5, F1, F2, F3, I4, K4, L3 and L4 were read again on 28 December 2026**, after the server of S05 to S17. The table of counts is from before that.

"Met" means that the code or its tests show it, or the handoff says so. It does not mean that a lawyer agrees.

| State | Checks | Meaning |
| --- | --- | --- |
| Met | 14 | Nothing to do now |
| Done here | 4 | Fixed or written in this change |
| Partly met | 17 | Some of it is in place, and the row says what is missing |
| Client | 8 | Waits for an answer or a paper from the client |
| Outside advice | 9 | Waits for the Education Bureau or a lawyer |
| Sukhad | 4 | Server or data work |
| Later stage | 9 | Before that feature is switched on |

## A Seller and school status

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| A1 | Classify the teaching | Outside advice | **Not settled.** The client says that explainer videos, notes and tests are not tutoring, and need no registration. No source we found makes that difference. See "Do we need to register?" below. Ask the Education Bureau in writing before the first sale. |
| A2 | School registration route | Outside advice | Only if A1 says that we are a school. |
| A3 | Business registration | Client | **Not settled.** The client says that none is needed, but the tax office's page says otherwise. See "Do we need to register?" below. |
| A4 | Company name on the site, emails and receipts | Partly met | The footer, course page, checkout, receipts and emails all read one setting, `RECEIPT_ISSUER`. The client gave the name "DSE Celestial". Still missing: whether that is a registered company, and its exact registered name, or a business name of a person. |
| A5 | School advertising | Met | No page claims registration. Search engines are kept out until launch. |

## B Registration forms

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| B1 | Notice where details are given | Met | Registration, the page for a missing name or phone, the parent contact, checkout and tickets each say how the details are used. |
| B2 | Who answers requests | Partly met | The client gave an email and an address. The job title of the person who answers is missing, and the address is not complete (G2). |
| B3 | Only necessary details | Met | Name and phone are asked once (decision 6). The client keeps the phone required but unverified, so write down why it is needed. |
| B4 | Other people's details | Done here | The parent contact is optional, and the student is asked to tell the parent first. A parent can ask for removal through support. |
| B5 | Cookies and addresses | Met | Read in the code: two cookies, no network address stored or logged by us, and recent courses **and searches** kept in the browser. We also keep the browser and system of each signed-in device, and for a short time a keyed hash made from the network, to limit guesses. The privacy policy must say all of this. Check the hosted site again. |

## C Accounts and cloud data

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| C1 | Supplier terms | Client | Whoever owns the hosting, Neon, Brevo and payment accounts accepts and keeps their data terms. |
| C2 | Data outside Hong Kong | Partly met | The database is planned in Singapore, and the registration page says that some suppliers are abroad. Backup and support locations are not written down. |
| C3 | Staff access | Partly met | Tests ask every request as each of the nine roles, and compare it with a list written by hand. Nobody independent has looked. |
| C4 | Lost email | Met | Decided on 27 December 2026: nobody gives an account back without proof of who owns it. A phone number that was never checked, or a parent contact, is not proof. |
| C5 | Made-up data and restore test | Sukhad | Previews use made-up data only. No restore has been tried on hosting. |

## D Minors and parents

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| D1 | Under-18 purchases | Outside advice | Decision 20 lets them buy. The client now asks for legal confirmation before launch. |
| D2 | Words a young reader understands | Partly met | The notice is short and in plain words. Nobody young has tried it yet. |
| D3 | A call is not proof | Met | Safeguards are in "Parent contact" in the S02 web contract. Staff need training. |
| D4 | Requests by a legal guardian | Done here | Steps are in [privacy-and-incidents.md](privacy-and-incidents.md). |
| D5 | Who must report child abuse | Outside advice | It depends on A1 and on each tutor's profession. |

## E Privacy requests

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| E1 | Clock and record | Partly met | Steps written, and requests can come to the client's email. The person is not named. |
| E2 | A copy within 40 days | Met | The page for these requests makes the copy, and shows the last day for an answer. Files are in it by name only. |
| E3 | Corrections | Partly met | People correct their own details. Steps written for the rest. |
| E4 | Delays and refusals | Partly met | Steps written. Letter templates are not. |
| E5 | Record of refusals for 4 years | Met | Requests of accounts stay, also after the account is deleted. The yearly list offers them after 4 years. One by email or letter needs the list of [privacy-and-incidents.md](privacy-and-incidents.md). |

## F Deletion and incidents

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| F1 | How long each kind is kept | Partly met | The client decided on 27 December 2026 that personal data is deleted when its purpose ends. That replaces "nothing is deleted automatically". Payment records stay at least 7 years, and records of refused privacy requests at least 4. A yearly list for a Super admin shows accounts, tickets, invitations, written work, chats and old privacy requests that were not used for a year (4 years for the last), and a person decides about each. The client has not confirmed these times. |
| F2 | Closing an account | Met | A person asks on the site, and a Super admin deletes after a second look. Payment records stay for 7 years without the person's details. Not tried on hosting. |
| F3 | Deletion in backups and suppliers | Partly met | Whoever brings a copy back deletes the same people again (`getting-data-back.md`). How long Neon keeps its copies, and deletion at Brevo, Bunny and the payment company, wait for those accounts. |
| F4 | Plan for a leak | Done here | Steps written. Name the lead, and practise once. |
| F5 | New law on reporting leaks | Outside advice | The checklist is out of date here. A 48-hour duty has since been proposed, and is not law yet. |

## G The offer

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| G1 | True claims | Partly met | No invented reviews or results in the app. Each course needs its own check when written. |
| G2 | Seller's name and address beside a price | Client | The address has a road and a district, but no building, street number or unit. Customs asks for the usual place of business. |
| G3 | Terms before paying | Met | Price, access and the refund policy are shown before paying. |
| G4 | No false pressure | Met | Places left come from the server. There is no countdown. |
| G5 | Sell only what can be delivered | Partly met | A full or closed course cannot be bought. Tutor and marking capacity is the client's to check. |

## H School fee rules, only if A1 says that we are a school

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| H1 | Course leaflet | Outside advice | Waits for A1. |
| H2 | Monthly fees | Outside advice | Waits for A1. A yes would not fit our one-off prices. |
| H3 | Receipt format | Outside advice | Waits for A1. |
| H4 | Refund when a course stops | Client | Not our duty unless we are a school, but we suggest the same rule. Decision 12, point 3. |
| H5 | Who may ask for a refund | Client | Only the student's account can. Someone who cannot sign in needs another way, such as the client's email. |

## I Refund terms

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| I1 | The 7-day rule is an extra | Partly met | The draft terms say that legal rights stay. The refund text should say it too, for a course that was not delivered or not as described. |
| I2 | Exact 7 days and half | Client | 7 days and at most half are confirmed. The start of the 7 days is still open. "Half" can be measured only after S05. |
| I3 | No unfair terms | Outside advice | Have the final texts read by a Hong Kong lawyer. |
| I4 | Notice of changes | Partly met | Decided on 27 December 2026: everyone accepts every new version at the next sign-in, important changes get 14 days' notice, and English counts if the languages differ, after a legal check. The notice is built: a version is announced on the site and by email, 14 days or more before it starts. A new use of personal data still needs consent first. |
| I5 | Keep the terms of each order | Met | The order page links to the exact text that the order was made under. |

## J Payments and records

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| J1 | Each way to pay | Client | The client wants AlipayHK, Visa, Mastercard and American Express. We read those four as the ways for launch. American Express is not one of the nine ways that the site knows, so it must be added. No payment company is chosen. |
| J2 | Payer and student apart | Met | A parent can pay, and gets no access. Test again with the real company. |
| J3 | 7 years of records | Met | Orders cannot be deleted with an account. Finance checks the sums against the bank. |
| J4 | Tax and receipt | Partly met | No tax line. The seller's details are not complete (A3, A4, G2). |
| J5 | Refund approval | Met | Decided on 27 December 2026: Finance and Super admins decide, and two people above HK$1,000 for one order. The server does this. |

## K Teaching

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| K1 | Who owns the code and courses | Client | Needs written agreements with the developers and tutors. Decision 3. |
| K2 | Exam papers and student work | Later stage | S05 to S07. Record the rights to each paper and video before upload. |
| K3 | Recordings | Later stage | The client removed live classes on 27 December 2026. If a video ever shows or names a student, ask first. |
| K4 | Essays and marks | Met | Only the student sees them, and the staff who may mark. Marking waits for the client's yes to staff help. |
| K5 | Reporting route | Partly met | A route for every tutor is written. Name a contact and train tutors before teaching. |

## L Marketing messages

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| L1 | Permission | Done here | The choice is separate and off. It now says what we use and what for. |
| L2 | Proof of the choice | Met | We keep the answer, the time, which text was shown and in which language. The rows from before this change have no text. |
| L3 | Sender details | Later stage | The site sends no marketing email. A campaign is a banner and a coupon. Needed before the first email of that kind. |
| L4 | Unsubscribe link | Later stage | As L3. People change their choice on their account page. The link must work signed out. |
| L5 | Young recipients | Met | Nothing is sent now, and the parent contact is never used for news. |

## M Later features

| Check | Subject | State | Now |
| --- | --- | --- | --- |
| M1 | Accessibility | Partly met | Automated checks run on the pages. Nobody has used a screen reader on them yet. |
| M2 | Public thread | Later stage | S09. |
| M3 | Daily game | Later stage | S10. |
| M4 | AI | Later stage | Off until decision 17. |
| M5 | Gifts and schools | Later stage | End of S04. Keep them for a named course, never as money to spend. |

## Do we need to register?

The client said on 27 December 2026 that neither registration is needed, because the site sells explainer videos, notes and tests, and does not tutor. These are two separate laws, so we checked each one. This is a developer's reading, not legal advice.

**Business registration (Inland Revenue Department): the sources say yes, if the business is carried on in Hong Kong.**

- The [tax office's page](https://www.ird.gov.hk/eng/tax/bre_abr.htm) counts "any form of trade, commerce, craftsmanship, profession, calling or other activity carried on for the purpose of gain", through a shop or the internet. What is sold makes no difference. We found no exception for videos or education.
- A person or partnership applies within one month of starting. A Hong Kong company gets it when the company is set up.
- Not applying can mean a fine of HK$5,000 and up to one year in prison.
- **What we cannot tell:** who the seller is, and whether the business is run from Hong Kong. The client's address there suggests that it is.

**Education registration (Education Bureau): the sources do not settle it.**

| Points to no | Points to yes |
| --- | --- |
| A [2006 reply](https://www.info.gov.hk/gia/general/200601/18/P200601170146_print.htm) says that tutoring by internet or telephone need not register. | The [law's definition](https://www.edb.gov.hk/en/sch-admin/sch-registration/about-sch-registration/index.html) covers "any other educational course by any means", for 20 people in a day or 8 at once. |
| That reply saw no risk to safety or health, and we have no classrooms. | A [2017 reply](https://www.info.gov.hk/gia/general/201705/24/P2017052400659.htm) leaves out courses only for a skill or hobby, such as painting. Preparing for the HKDSE is not one. |
| | Marked essays and answers from tutors, which our plan has, look more like teaching than videos do. |

- **No source mentions recorded videos, or treats "explainer" and "tutoring" differently.** That a page does not mention us does not mean that we are exempt.
- The [Education Ordinance bill of November 2026](https://www.legco.gov.hk/yr2026/english/brief/edbtpdsd62_20261112-e.pdf) is about teachers' certificates. Its brief does not mention online courses.
- Decisions 11 and 12 also ask for the Education Bureau's answer, before enrolment and before payments.

**What to ask**

| Office | Question |
| --- | --- |
| Business Registration Office, Inland Revenue Department | We sell access to online study videos, notes and tests from an address in Hong Kong. Who must register, in what name, and from which day? |
| School Registration and Compliance Section, Education Bureau, 2186 6420 or [sr@edb.gov.hk](mailto:sr@edb.gov.hk) | We sell online HKDSE courses: recorded videos, notes and tests. Tutors mark essays and answer students' questions in writing, and an AI tutor also answers. There is no classroom and no live lesson. More than 20 students may use it in a day. Is this a school under the Education Ordinance (Cap. 279)? Does it change if we leave out the marking, the tutors' answers or the AI tutor? Please answer in writing. |

## Paused, and what to ask when it resumes

Eshan paused the legal work on 27 December 2026, until the client's documents are ready. Building goes on with S05 to S07. Pausing changes none of the answers above: the rows that wait still have to be finished before registration opens or the first sale, as each one says.

To resume, ask the client these questions. The two for the offices are under "What to ask" above.

| Question | Rows |
| --- | --- |
| What did the Business Registration Office answer, and what is the registration number? | A3 |
| What did the Education Bureau answer in writing? | A1, A2, group H |
| Is "DSE Celestial" a registered company or a business name? If it is a business name, who owns it? | A4, J4 |
| What are the building, street number, floor and unit of the address? | B2, G2 |
| What is the job title of the person who answers privacy requests? | B2, E1 |
| Who takes charge if data leaks or a student is in danger? | [Privacy and incidents](privacy-and-incidents.md) |
| When do the 7 refund days start: at payment, or when the course opens? | I2 |
| What does a student get back if the client cancels or stops a course? | H4 |
| Can a student who cannot sign in ask for a refund by email? | H5 |
| Which payment company, and does it accept American Express? | J1 |
| Which lawyer confirms that students under 18 can buy, and checks the texts? | D1, I4 |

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
