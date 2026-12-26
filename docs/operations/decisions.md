# Rollout decisions

Each open row has a safe fallback, in the Recommendation column, that applies until the named person decides. Record the decision and its date here.

| # | Decision | Recommendation | Who decides | Blocks | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Which branch is the trunk? **Decided 26 December 2026: `staging`.** | Issue branches start from `staging` and merge back into it. `main` receives approved releases only. Wherever a brief says to branch from `main`, use `staging`. | Both developers | S00 | Decided |
| 2 | Who is the partner? The briefs never name them. **Confirmed 26 December 2026: Sukhad Sahay.** | Sukhad leads platform and data. See `docs/ownership.md`. | Eshan | S00 | Decided |
| 3 | Which licence covers the repository? **Chosen by Eshan, 26 December 2026: all rights reserved, replacing MIT.** | `LICENSE` keeps Sukhad Sahay as copyright holder, as before. Sukhad accepted this on 26 December 2026. Whether the client or both developers should hold the rights is still open, and needs a written agreement. | Sukhad, as copyright holder, and the client | S01 | Licence decided; holder open |
| 4 | Which GitHub plan? Branch protection and rulesets are unavailable for this private repository on its current plan. | Upgrade the owning account. Until then, use recorded human review and accept that direct pushes cannot be blocked. | Repository owner | Before first production release | Open |
| 5 | Where is the site hosted, and on which plan? **Chosen by Eshan, 26 December 2026: Cloudflare Workers, replacing Vercel.** | A client-owned Cloudflare account with both developers as members. Start on the free plan, and expect to need the paid one for sign-in. The client still has to confirm, because their brief names Vercel. See record 0012. | Client | First preview in S01 | Host chosen; client confirmation and account open |
| 6 | Must returning users retype first name, last name and phone at every login? **Yes, answered by Eshan on 26 December 2026.** | All three are entered at every sign-in, as the brief says. Ordinary session refresh never asks. | Client | S02 | Decided |
| 7 | Which SMS and mail providers? | Build against a fake transport first. Choose before staging tests. | Client | End of S02 | Open |
| 8 | Which payment provider, and which of the nine methods? | Request merchant terms now. No provider's coverage of FPS, PayMe and AlipayHK has been verified. | Client and finance | S04 | Open |
| 9 | Who sees the global thread? | Signed-in eligible members only. The public reads approved DSE Insights articles. | Content and moderation leads | S09 | Open |
| 10 | How does the daily game grant access? | A separate paid game entitlement, so a single-subject learner never receives another subject's premium questions. | Client and academic lead | S10 | Open |
| 11 | Launch scope and first cohort | One paid course with a tutor, protected lesson, marking, refund path and support | Client and academic lead | S16 | Open |
| 12 | Access length, refund terms, taxes, receipt fields | No live sales until written terms exist | Client and finance | S04 | Open |
| 13 | Who receives essay reports? **The student only, following decision 18.** | No copy goes to anyone else. | Client | S07 | Decided |
| 14 | Questions per day | Five, with six available to an authorised editor. Reset at Hong Kong midnight. | Academic lead | S10 | Open |
| 15 | Retention of recordings, chats, essays and audit records | Collect nothing beyond the stated purpose until periods are set | Client and privacy lead | S05 | Open |
| 16 | Peak learners, recovery objectives, support hours, budget | Use the starting targets in DSC-02 section I1 | Client and operators | S15 | Open |
| 17 | AI provider and data use | AI features stay disabled; human support works | Client and privacy lead | S12 | Open |
| 18 | Does the product have a parent side? **Decided by the client, reported by Eshan on 26 December 2026: no.** | Remove the parent role, accounts, dashboard, links, reports and monitoring from every stage. See "Client decision: no parent side" below. | Client | S02 | Decided |
| 19 | How do people get an account? **Decided by the client, reported by Eshan on 26 December 2026.** | Everyone who registers becomes a Student, with full name, phone and email on their account. Staff get in only by an invitation or a grant from the Super admin dashboard. | Client | S02 | Decided |
| 20 | How do learners under 18 agree to the terms, with no parent account? **Eshan answered on 26 December 2026 that they may register themselves and that this is legal.** | Build it that way. No written legal advice has been seen, so a written confirmation is a check before real registration opens. | Client | S16, not building | Decided, confirmation pending |
| 21 | May a parent pay for a learner's course? **Yes, answered by Eshan on 26 December 2026.** | The learner's own account buys, and a parent's payment app can be the way to pay. The parent needs no account. Checkout must not require the payer's name to match the learner's. | Client | S04 | Decided |
| 22 | Whose name goes on the receipt when a parent pays? **The student's, answered by Eshan on 26 December 2026.** | Receipts always carry the student's name and details, whoever pays. | Client | S04 | Decided |
| 23 | How do staff recognise a parent who contacts support? **Answered by Eshan on 26 December 2026: the student's dashboard holds a parent's name and phone.** | Staff compare the caller with that saved contact. It is a detail on the student's account, not a parent account or link. The contract is in `docs/contracts/s02-web-proposal.md`. | Client | S02 to save it, S04 for support | Decided |
| 24 | What are the rules for the parent contact? **Proposed to Eshan, who agreed on 26 December 2026 and asked that it be safe from scams.** | Optional, filled in by the student, and its phone is not checked by a code. After calling back the saved number, staff may discuss orders, refunds and course access. They never discuss marks, private messages or sign-in details. The safeguards are in "Parent contact" in the S02 web contract. | Eshan | S02 to save it, S04 for support | Decided |

## Client decision: no parent side

The briefs and the demo are not edited, so this decision overrides them wherever they mention a parent or guardian. The parent contact in decision 23 is the only exception:

- **DSC-02:** R08, P27, guardian links and family permissions in sections B2 and B3, stage S08 and the parent attendance step of W10.
- **DSC-01:** the family-link test in S02, the family grants and parent views in S08, and the guardian copy of essay reports.
- **Demo:** the Parent workspace and its ten menu entries. Feedback and Sharing were used only there, so 72 of the 74 menu destinations remain.
- **Architecture record 0007** names parent responses as private. That rule now has nothing to apply to.

The ten experiences in the briefs become nine, and the ten-role access test becomes a nine-role test. Teaching staff still record a learner's attendance, and learners still see their own performance.

## Conflicts with the briefs

| Conflict | Proposed resolution |
| --- | --- |
| The briefs host the site on Vercel. | Decision 5: use Cloudflare. Record 0012 says how to read each mention. |
| The briefs call the repository `DSC`. It is `DSE`. | Keep `DSE`. Record the mapping in `CLAUDE.md` and use the real name in every command. |
| The briefs assume `main` holds the baseline. It does not. | Decision 1. |
| The demo's checksum in the brief does not match the file on GitHub. | No content differs. Eshan's local copy matches `5cdcda00…661e` exactly. Git stored it with Unix line endings, giving `0daa38af…1bf1`. Record both. |
| The brief lists the demo's source tree, checklist and tests. None are in the repository. | Treat the HTML as the only reference. Add the source if either developer still has it. |
| The three original input files are absent. | Use the transcript in Appendix O of DSC-02. |
| DSC-02 finishes journey W02 in S05, but course publishing is in S03. | Build publishing in S03 without media, then close W02 in S05 when video and notes exist. |
| Notifications sit in S13, but S04, S05 and S07 journeys need them. | Build a minimal in-app notification service in S04. S13 adds preferences and quiet hours. |
