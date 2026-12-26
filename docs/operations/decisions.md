# Rollout decisions

Each open row has a safe fallback, in the Recommendation column, that applies until the named person decides. Record the decision and its date here.

| # | Decision | Recommendation | Who decides | Blocks | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Which branch is the trunk? **Decided 26 December 2026: `staging`.** | Issue branches start from `staging` and merge back into it. `main` receives approved releases only. Wherever a brief says to branch from `main`, use `staging`. | Both developers | S00 | Decided |
| 2 | Who is the partner? The briefs never name them. | Record Sukhad Sahay, who made the initial commit and holds the copyright line. This is an inference to confirm. | Eshan | S00 | Open |
| 3 | Which licence covers the repository? **Chosen by Eshan, 26 December 2026: all rights reserved, replacing MIT.** | `LICENSE` keeps Sukhad Sahay as copyright holder, as before. Sukhad accepts by approving the licence pull request. Whether the client or both developers should hold the rights is still open, and needs a written agreement. | Sukhad, as copyright holder, and the client | S01 | Licence decided on merge; holder open |
| 4 | Which GitHub plan? Branch protection and rulesets are unavailable for this private repository on its current plan. | Upgrade the owning account. Until then, use recorded human review and accept that direct pushes cannot be blocked. | Repository owner | Before first production release | Open |
| 5 | Which Vercel plan? Hobby does not support collaboration on private repositories. | A client-owned Pro team with both developers as members. | Client | First preview in S01 | Open |
| 6 | Must returning users retype first name, last name and phone at every login? | Follow the brief's default, which is yes, until the client chooses. Ordinary session refresh never asks. | Client and privacy lead | S02 | Open |
| 7 | Which SMS and mail providers? | Build against a fake transport first. Choose before staging tests. | Client | End of S02 | Open |
| 8 | Which payment provider, and which of the nine methods? | Request merchant terms now. No provider's coverage of FPS, PayMe and AlipayHK has been verified. | Client and finance | S04 | Open |
| 9 | Who sees the global thread? | Signed-in eligible members only. The public reads approved DSE Insights articles. | Content and moderation leads | S09 | Open |
| 10 | How does the daily game grant access? | A separate paid game entitlement, so a single-subject learner never receives another subject's premium questions. | Client and academic lead | S10 | Open |
| 11 | Launch scope and first cohort | One paid course with a tutor, protected lesson, marking, refund path and support | Client and academic lead | S16 | Open |
| 12 | Access length, refund terms, taxes, receipt fields | No live sales until written terms exist | Client and finance | S04 | Open |
| 13 | Who receives essay reports? | The student only. A linked guardian needs explicit permission. | Academic and privacy leads | S07 | Open |
| 14 | Questions per day | Five, with six available to an authorised editor. Reset at Hong Kong midnight. | Academic lead | S10 | Open |
| 15 | Retention of recordings, chats, essays and audit records | Collect nothing beyond the stated purpose until periods are set | Client and privacy lead | S05 | Open |
| 16 | Peak learners, recovery objectives, support hours, budget | Use the starting targets in DSC-02 section I1 | Client and operators | S15 | Open |
| 17 | AI provider and data use | AI features stay disabled; human support works | Client and privacy lead | S12 | Open |

## Conflicts with the briefs

| Conflict | Proposed resolution |
| --- | --- |
| The briefs call the repository `DSC`. It is `DSE`. | Keep `DSE`. Record the mapping in `CLAUDE.md` and use the real name in every command. |
| The briefs assume `main` holds the baseline. It does not. | Decision 1. |
| The demo's checksum in the brief does not match the file on GitHub. | No content differs. Eshan's local copy matches `5cdcda00…661e` exactly. Git stored it with Unix line endings, giving `0daa38af…1bf1`. Record both. |
| The brief lists the demo's source tree, checklist and tests. None are in the repository. | Treat the HTML as the only reference. Add the source if either developer still has it. |
| The three original input files are absent. | Use the transcript in Appendix O of DSC-02. |
| DSC-02 finishes journey W02 in S05, but course publishing is in S03. | Build publishing in S03 without media, then close W02 in S05 when video and notes exist. |
| Notifications sit in S13, but S04, S05 and S07 journeys need them. | Build a minimal in-app notification service in S04. S13 adds preferences and quiet hours. |
