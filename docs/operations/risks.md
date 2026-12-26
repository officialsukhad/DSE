# Risks

| Risk | Effect | Response | Owner |
| --- | --- | --- | --- |
| Payment merchant approval is slow | S04 cannot close | Apply now, and build against signed test events | Eshan with client |
| Row rules tested as the database owner | Cross-learner leaks go unseen | Test with the restricted role on a reused connection | Partner |
| Direct pushes to `staging` and `main` cannot be blocked | Unreviewed code lands | Upgrade the plan, and keep production credentials separate | Repository owner |
| Demo content reaches production | Fictional reviews, scores or admissions facts look real | Release guard rejects demo data; reference files stay out of builds | Both |
| Learners are minors, and there is no parent account | Privacy duties, and no built-in way to record a parent's consent | Eshan reports that this is legal. The client gives written confirmation, from qualified Hong Kong advice, before real registration opens. | Client |
| JUPAS and exam rules lack a reviewed source | Misleading advice | Keep calculations off until sources are dated and approved | Academic lead |
| Two reviewers share the same blind spots | Security flaws pass review | Independent review of identity, payments, privacy and recovery before launch | Client |
| Registration opens before attempt limits exist | Guessing codes and passwords, and a large SMS bill | It stays off until a real message provider is added, which must wait for the limits in S02.3 | Partner |
| A caller pretends to be a parent | A student's orders or access are told to a stranger | The safeguards under "Parent contact" in the S02 web contract. They lower this risk but cannot remove it, so staff also need training before launch. | Client and support lead |
| Scope is very large for two people | The pilot slips | Private sandbox slice after S05; re-estimate after S02 and the first sandbox checkout | Both |

Review this list when a stage closes.
