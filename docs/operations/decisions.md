# Rollout decisions

Each open row has a safe fallback, in the Recommendation column, that applies until the named person decides. Record the decision and its date here.

| # | Decision | Recommendation | Who decides | Blocks | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Which branch is the trunk? **Decided 26 December 2026: `staging`.** | Issue branches start from `staging` and merge back into it. `main` receives approved releases only. Wherever a brief says to branch from `main`, use `staging`. | Both developers | S00 | Decided |
| 2 | Who is the partner? The briefs never name them. **Confirmed 26 December 2026: Sukhad Sahay.** | Sukhad leads platform and data. See `docs/ownership.md`. | Eshan | S00 | Decided |
| 3 | Which licence covers the repository? **Chosen by Eshan, 26 December 2026: all rights reserved, replacing MIT.** | `LICENSE` keeps Sukhad Sahay as copyright holder, as before. Sukhad accepted this on 26 December 2026. Whether the client or both developers should hold the rights is still open, and needs a written agreement. | Sukhad, as copyright holder, and the client | S01 | Licence decided; holder open |
| 4 | Which GitHub plan? Branch protection and rulesets are unavailable for this private repository on its current plan. | Upgrade the owning account. Until then, use recorded human review and accept that direct pushes cannot be blocked. | Repository owner | Before first production release | Open |
| 5 | Where is the site hosted, and on which plan? **Chosen by Eshan, 26 December 2026: Cloudflare Workers, replacing Vercel, on the free plan until sign-in goes online, then paid.** | A client-owned Cloudflare account with both developers as members. The free plan is for a private preview, because it cannot run sign-in. See "Free plan" in record 0012. The client still has to confirm the host, because their brief names Vercel. | Client | First preview in S01 | Host chosen; client confirmation and account open |
| 6 | Must returning users retype first name, last name and phone at every login? **No, decided by the client, reported by Eshan on 26 December 2026. This replaces the earlier yes.** | A returning person gives only their email and password, and staff also their authenticator app. Name and phone are asked once, at registration. Changing them later needs the password again, and for staff the app. See "Simpler sign-in" in the S02 web contract. | Client | S02 | Decided; server and pages not changed yet |
| 7 | Which SMS and mail providers? **Decided by Eshan, 26 December 2026: no SMS at all, and Brevo for email, replacing Resend.** The client confirmed the same day that the phone is only a field for now. | A phone number is required once, at registration, and no code checks it. The email is what we verify. Checking the phone may come at a later stage, as its own decision. See "No SMS" below, and record 0013 for what Brevo needs. | Eshan | S02 | Decided |
| 8 | Which payment provider, and which of the nine methods? | Request merchant terms now. No provider's coverage of FPS, PayMe and AlipayHK has been verified. | Client and finance | S04 | Open |
| 9 | Who sees the global thread? | Signed-in eligible members only. The public reads approved DSE Insights articles. | Content and moderation leads | S09 | Open |
| 10 | How does the daily game grant access? | A separate paid game entitlement, so a single-subject learner never receives another subject's premium questions. | Client and academic lead | S10 | Open |
| 11 | Launch scope and first cohort | One paid course with a tutor, protected lesson, marking, refund path and support | Client and academic lead | S16 | Open |
| 12 | Access length, refund terms, taxes, receipt fields. **Answered by the client, reported by Eshan on 26 December 2026.** | 12 months of access, and staff can set another length for a course. Full refund within 7 days if the student watched no more than half of the course. After that, "the admin" decides from the student's progress report and use. "Half of the course" cannot be checked until S05 records what was watched. When access ends, the course closes, but the student can still sign in for receipts and new purchases. No tax line. The client may change the refund rule later. **Still open:** (1) When the 7 days start. A batch can start weeks after the payment. (2) Which staff "the admin" means. Today Finance and Super admins can decide, with a second person above HK$1,000 (decision 28). Super admins only would change a permission. (3) What a student gets when we cancel or stop a course. We suggest all of it before the start, and the unused part after, within a month. The Education Bureau asks this of [the schools it registers](https://www.edb.gov.hk/attachment/en/edu-system/other-edu-training/non-formal-curriculum/circular_exor(e)-r1.pdf), so it is a fair floor for us. | Client and finance | First real sale | Decided, except the three open parts |
| 13 | Who receives essay reports? **The student only, following decision 18.** | No copy goes to anyone else. | Client | S07 | Decided |
| 14 | Questions per day | Five, with six available to an authorised editor. Reset at Hong Kong midnight. | Academic lead | S10 | Open |
| 15 | Retention of recordings, chats, essays and audit records. **Answered by the client, reported by Eshan on 26 December 2026: nothing is deleted automatically. The tutor and the Super admin choose what to delete.** | A tutor deletes only in their own courses. Records of money stay at least 7 years, as the law says, and nobody can delete them or the audit log from these pages. The privacy law asks that data is kept no longer than necessary, so we suggest a yearly list of old student work for staff to review. The client has not answered that. The emails of ended staff invitations also wait for a period, and no page can delete them yet. | Client and privacy lead | S05 | Decided; yearly review and ended invitations open |
| 16 | Peak learners, recovery objectives, support hours, budget | Use the starting targets in DSC-02 section I1 | Client and operators | S15 | Open |
| 17 | AI provider and data use | AI features stay disabled; human support works | Client and privacy lead | S12 | Open |
| 18 | Does the product have a parent side? **Decided by the client, reported by Eshan on 26 December 2026: not for now.** The client may add a parent dashboard at a later stage, with verification. | Remove the parent role, accounts, dashboard, links, reports and monitoring from every stage. A later parent dashboard is a new decision and a new contract. See "Client decision: no parent side" below. | Client | S02 | Decided |
| 19 | How do people get an account? **Decided by the client, reported by Eshan on 26 December 2026.** | Everyone who registers becomes a Student, with full name, phone and email on their account. Staff get in only by an invitation or a grant from the Super admin dashboard. | Client | S02 | Decided |
| 20 | How do learners under 18 agree to the terms, with no parent account? **Decided by Eshan on 26 December 2026, and confirmed by the client the same day: they may register themselves, because this is an education platform. Nobody is asked their age.** | Build it that way. This is the client's decision, not legal advice, and nobody here has seen any. See the risk about minors in [risks.md](risks.md). | Client | S16 | Decided |
| 21 | May a parent pay for a learner's course? **Yes, answered by Eshan on 26 December 2026.** | The learner's own account buys, and a parent's payment app can be the way to pay. The parent needs no account. Checkout must not require the payer's name to match the learner's. | Client | S04 | Decided |
| 22 | Whose name goes on the receipt when a parent pays? **The student's, answered by Eshan on 26 December 2026.** | Receipts always carry the student's name and details, whoever pays. | Client | S04 | Decided |
| 23 | How do staff recognise a parent who contacts support? **Answered by Eshan on 26 December 2026: the student's dashboard holds a parent's name and phone.** | Staff compare the caller with that saved contact. It is a detail on the student's account, not a parent account or link. The contract is in `docs/contracts/s02-web-proposal.md`. | Client | S02 to save it, S04 for support | Decided |
| 24 | What are the rules for the parent contact? **Proposed to Eshan, who agreed on 26 December 2026 and asked that it be safe from scams.** | Optional, filled in by the student, and its phone is not checked by a code. After calling back the saved number, staff may discuss orders, refunds and course access. They never discuss marks, private messages or sign-in details. The safeguards are in "Parent contact" in the S02 web contract. | Eshan | S02 to save it, S04 for support | Decided |
| 25 | Which hosted database? **Decided by Eshan, 26 December 2026: Neon, replacing Supabase.** | Separate projects for staging and production, in Singapore. The free plan keeps only 6 hours of history, so use it for made-up data only. See record 0013. | Eshan | S02 hosted checks | Decided |
| 26 | Who checks the Traditional Chinese? **Eshan has a native reader, 26 December 2026.** | They read every page before launch, starting with sign-in and staff access. | Eshan | S16 | Reader arranged, reading not started |
| 27 | When are gifts, group places and school licences built? **Decided by Eshan, who approved the S04 plan on 26 December 2026: last in S04.** | They get their own small agreement, after one student can buy and be refunded. | Eshan | S04 | Decided |
| 28 | When does a refund need a second person, and what happens to the access? | A second person above HK$1,000 for one order. A full refund ends the access from that order, and a part refund keeps it. Built as settings, with the other defaults in the S04 contract. | Client and finance | First real sale | Open |
| 29 | How does a student who lost their email get their account back? | Nobody gives an account back until the rules are agreed, because the phone and the parent contact were never proven. | Client | S16 | Open |
| 30 | Should a small correction to the terms or the privacy policy ask everyone to accept again? Is asking at the next sign-in soon enough? Must people get notice before new terms start, and which language wins if the two differ? | Yes to the first two, which is how it is built. The third needs legal advice: a version can be scheduled, but no notice is sent. | Client | Before launch | Open |
| 31 | Will the client also teach in person, or run a registered tutorial school? **No, answered by the client, reported by Eshan on 26 December 2026: online tutoring only, and they say it needs no registration.** | Online only. The client confirms with the Education Bureau before the first sale, because our only source is a reply from 2006. If in-person teaching is ever added, ask again, because its rules on fees do not fit our one-off prices. | Client | First real sale | Decided |
| 32 | May students turn on an authenticator app too? | Not yet. Only staff can, and they must. Offer it to students as a choice once decision 29 says how someone who lost their app gets back in. | Client | S16 | Open |
| 33 | Does the client approve the terms, privacy and refund texts? **They said yes on 26 December 2026, through Eshan, but no text existed yet.** | A first text in both languages is written, outside the repository, for the client to read. Registration and checkout stay closed in production until they approve that text and a Super admin publishes it. | Client | Before launch | Open |

## Client decision: no parent side

The briefs and the demo are not edited, so this decision overrides them wherever they mention a parent or guardian. The parent contact in decision 23 is the only exception:

- **DSC-02:** R08, P27, guardian links and family permissions in sections B2 and B3, stage S08 and the parent attendance step of W10.
- **DSC-01:** the family-link test in S02, the family grants and parent views in S08, and the guardian copy of essay reports.
- **Demo:** the Parent workspace and its ten menu entries. Feedback and Sharing were used only there, so 72 of the 74 menu destinations remain.
- **Architecture record 0007** names parent responses as private. That rule now has nothing to apply to.

The ten experiences in the briefs become nine, and the ten-role access test becomes a nine-role test. Teaching staff still record a learner's attendance, and learners still see their own performance.

## No SMS

Eshan decided on 26 December 2026 that the site sends email only. This overrides the briefs wherever they ask for a verified phone or an SMS code, mainly D01 and section B2 of DSC-02.

What stays the same: a name and phone are required, recovery is by email, and staff use an authenticator app. None of these ever used SMS.

What is lost:

| Lost | Effect | What still protects us |
| --- | --- | --- |
| Proof that a phone is real | Someone can type any number that could exist, or a stranger's | The format is checked. Nothing may treat the number as proof of who someone is. |
| A cost for making many accounts | One person can open several accounts with several emails | Limits on each email and network. Watch for abuse of offers in S04. |
| A second way to reach someone who lost their email | Support cannot use the phone to give an account back | Support checks the person another way. S04 must write those rules. |
| A checked number for calling the student | A call may reach a stranger | Staff write to the verified email, and never discuss an account on a call to the student's number |

The parent's number was never checked by a code, so calling it back proves only that someone signed in to the account typed it. The 7-day wait, the email to the student and the limits on what staff may discuss now matter more. They are in "Parent contact" in the S02 web contract.

## Hong Kong requirements

On 26 December 2026 the client asked that the remaining questions follow the Hong Kong government's requirements. This is what we found that day. It is a developer's reading of public pages, not legal advice. The Privacy Commissioner's own guidance and the text of the laws could not be opened from here, so the privacy rows rely on the summaries linked below.

| Subject | What the source says | What we do |
| --- | --- | --- |
| Records of money | Business records, receipts included, are kept in English or Chinese for [at least 7 years](https://www.ird.gov.hk/eng/tax/bus_rke.htm). | Orders, payments, refunds, receipts and credit notes are never deleted before that. If someone's account is deleted, these stay. |
| Tax on a sale | [No sales tax or VAT](https://www.legalhub.gov.hk/details.php?a=5&v=our-tax-system). | No tax line. |
| Telling people about their data | When collecting it, say [the purpose, who may receive it, what is optional, what happens without it, and the right to see and correct it](https://www.clic.org.hk/en/topics/personalDataPrivacy/6_data_protection_principles). | The privacy policy and the registration page must cover each of these. The client still has to approve the texts. |
| Keeping data | [No longer than is necessary](https://www.clic.org.hk/en/topics/personalDataPrivacy/6_data_protection_principles). No number of years is given. | Decision 15: staff decide what to delete. Keeping everything for ever, with no review, may break this rule. A [proposed change to the law](https://cms.law/en/hkg/legal-updates/hong-kong-proposes-data-privacy-overhaul) would also ask for a written policy with the longest time, or how it is decided, and for people to be told it when their data is collected. It was not law on 26 December 2026. Check again before launch. |
| Seeing one's own data | A request is answered [within 40 days](https://www.clic.org.hk/en/topics/personalDataPrivacy/6_data_protection_principles). | The client names who answers. Support needs a way to export one person's data before launch. |
| Honest selling | Hiding important information, prices above all, or taking money for something that cannot be supplied, is an offence, with [up to HK$500,000 and five years in prison](https://www.customs.gov.hk/hcms/filemanager/en/content_201/TDO_Booklet_EN_Full.pdf). | The full price, access length and refund terms are shown before payment. Sales stop when a batch is full. |
| Cooling-off period | We found none in force for online courses. The government's [2026 proposal](https://www.cedb.gov.hk/assets/resources/cedb/consultations-and-publications/Summary_of_proposals-Trade_Descriptions_Ordinance_2026_en.pdf) covers beauty and fitness. | Refund terms are the client's choice. Check the proposal again before launch. |
| Registering as a school | Tutoring by internet or telephone [need not register](https://www.info.gov.hk/gia/general/200601/18/P200601170146_print.htm). That reply is from 2006, and we found nothing newer. Teaching [20 or more people in a day, or 8 or more at one time](https://www.edb.gov.hk/attachment/en/edu-system/other-edu-training/non-formal-curriculum/pamphlet.pdf), can make a place a school, and those schools collect fees in equal monthly parts, not all at once. | Online only, by decision 31. The client confirms it with the Education Bureau before the first sale. |
| Buyers under 18 | A contract with someone under 18 for something that is not a "necessary" [may not hold](https://www.clic.org.hk/en/topics/consumer_complaints/consumer_contracts/q2), so the seller may be unable to insist on payment. | They may buy, as decided. Finance should expect to refund such an order if it is challenged. |
| AI | The Privacy Commissioner's framework asks for [a risk assessment, care with the data used, and security](https://www.digitalpolicy.gov.hk/en/our_work/digital_government/business_facilitation/business_facilitation_advisory_committee/business_facilitation_advisory_committee/doc/58BFAC_Paper_8_25_PCPD.pdf). | AI stays off until decision 17 names a provider and someone has done that assessment. |

**Not answered by any rule we found**, so the recommendation in each row still applies: 3, 4, 5, 8, 9, 10, 11, 14, 16, 28, 29 and 30. On which language wins (30), the government's own [iAM Smart](https://www.iamsmart.gov.hk/en/privacy_and_terms.html) terms say that English does. That is an example, not a rule.

Decision 33 has the state of the terms, privacy and refund texts.

## Conflicts with the briefs

| Conflict | Proposed resolution |
| --- | --- |
| The briefs ask for name and phone at every login. | Decision 6: they are asked once, at registration. |
| The briefs require a verified phone. | Decision 7: the phone is required but not verified. The email is. |
| The briefs name Supabase and Resend. | Decisions 7 and 25: use Neon and Brevo. Record 0013 says why. |
| The briefs host the site on Vercel. | Decision 5: use Cloudflare. Record 0012 says how to read each mention. |
| The briefs call the repository `DSC`. It is `DSE`. | Keep `DSE`. Record the mapping in `CLAUDE.md` and use the real name in every command. |
| The briefs assume `main` holds the baseline. It does not. | Decision 1. |
| The demo's checksum in the brief does not match the file on GitHub. | No content differs. Eshan's local copy matches `5cdcda00…661e` exactly. Git stored it with Unix line endings, giving `0daa38af…1bf1`. Record both. |
| The brief lists the demo's source tree, checklist and tests. None are in the repository. | Treat the HTML as the only reference. Add the source if either developer still has it. |
| The three original input files are absent. | Use the transcript in Appendix O of DSC-02. |
| DSC-02 finishes journey W02 in S05, but course publishing is in S03. | Build publishing in S03 without media, then close W02 in S05 when video and notes exist. |
| Notifications sit in S13, but S04, S05 and S07 journeys need them. | Build a minimal in-app notification service in S04. S13 adds preferences and quiet hours. |
