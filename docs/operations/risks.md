# Risks

| Risk | Effect | Response | Owner |
| --- | --- | --- | --- |
| Payment merchant approval is slow | S04 cannot close | Apply now, and build against signed test events | Eshan with client |
| Row rules tested as the database owner | Cross-learner leaks go unseen | Test with the restricted role on a reused connection | Partner |
| Direct pushes to `staging` and `main` cannot be blocked | Unreviewed code lands | Upgrade the plan, and keep production credentials separate | Repository owner |
| Demo content reaches production | Fictional reviews, scores or admissions facts look real | Release guard rejects demo data; reference files stay out of builds | Both |
| Learners are minors, and there is no parent account | Privacy duties, and no built-in way to record a parent's consent | The client decided that they may register and buy, and that nobody is asked their age. An order by someone under 18 may not be binding, so expect to refund one that is challenged. Nobody here has seen legal advice. Qualified Hong Kong advice before launch would lower this risk. | Eshan and client |
| JUPAS and exam rules lack a reviewed source | Misleading advice | Keep calculations off until sources are dated and approved | Academic lead |
| Two reviewers share the same blind spots | Security flaws pass review | Independent review of identity, payments, privacy and recovery before launch | Client |
| A stranger uses up someone's limits | The owner cannot sign in or get a code until the wait ends, a day at most | Guesses are also counted by network, so the owner's own place usually still works, and recovery clears the count for the password. Watch it during the pilot. | Partner |
| Phone numbers are not verified | Fake or mistyped numbers, several accounts for one person, and calls that reach a stranger | Never treat a phone as proof of who someone is. See "No SMS" in `decisions.md`. | Both |
| Sign-in no longer asks for name and phone | Someone with a stolen password gets in without a question, and the owner is not told. The question never kept anyone out, because different details could be confirmed, but it did email the owner. | Long passwords, limits on guesses, the list of devices, and the password again before any change. Decision 32 asks about an authenticator app for students. | Both |
| Brevo's free plan sends [300 emails a day](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan) and holds the rest | Codes arrive after they expire, so nobody can register or recover an account. Someone could use it up on purpose. | A total below 300 for any 24 hours in our own server, with some kept back for everything except new registrations. Move to a paid plan when needed. | Partner |
| Brevo starts blocking new network addresses by itself | Codes stop arriving weeks after launch, because the hosting may have no fixed address | Turn the blocking off for API keys, and check again after launch. See record 0013. | Eshan |
| Brevo keeps copies of our emails | Someone signed in to Brevo could read a code that still works | Few people with access, a second step on each login, and copies kept for 1 month | Eshan |
| Neon's free plan stops after 100 compute hours in a month, and can go back only 6 hours | The site stops until the next month, or data is lost | Made-up data only. Nothing may call the database constantly. Move to the paid plan, with 7 days of history, before real people register. | Eshan |
| A member of staff loses both the app and the backup codes | They cannot get back in | `staff:reset-second-step` clears it and records why, also online with `--hosted`. Whoever runs it has to be sure who asked. | Partner |
| Someone with the database owner's login changes audit records | A staff change can be hidden | The web app never has that login. The client decides who holds it before launch. | Client and partner |
| A caller pretends to be a parent | A student's orders or access are told to a stranger | The safeguards under "Parent contact" in the S02 web contract. They lower this risk but cannot remove it, so staff also need training before launch. | Client and support lead |
| Scope is very large for two people | The pilot slips | Private sandbox slice after S05; re-estimate after S02 and the first sandbox checkout | Both |

Review this list when a stage closes.
