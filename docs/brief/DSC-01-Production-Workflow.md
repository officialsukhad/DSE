# DSC production workflow for two developers

**DSE Celestial · HKDSE learning platform · 26 December 2026**  
**Repository** Private GitHub repository `DSC`. **People** Eshan Jain and one collaborator, each with an individual Claude Code account.

**Quick navigation**

- **First day** Sections 1–4 cover the GitHub baseline, setup and read-only kickoff.
- **Every issue** Section 5 includes prompts and Git examples. Section 8 covers handoffs, interrupted sessions and conflict recovery.
- **Planning** Section 6 is the ordered build sequence. Section 7 lists the service accounts and environments.
- **Release** Sections 9–11 cover acceptance, promotion, recovery, client decisions and reference links.

**Companion file** [DSC-02-Claude-Code-Prompt.md](./DSC-02-Claude-Code-Prompt.md). Keep the two files in the same folder. Use a code editor or GitHub's Markdown view.

## 1. The first working session

**Today's finish line is a reviewed project baseline.** Start with one person directing Claude Code. The other independently walks through the demo, reviews the plan and checks that the first branch is safe to merge. Begin parallel development only after the first shared contracts have merged.

1. **Eshan** checks the existing repository, keeps the original demo intact, and adds the two Markdown files together in a documentation branch. Put them under `docs/brief/`. The production prompt includes the requirements from all three text inputs. Keeping the originals in `docs/brief/inputs/` is useful for comparison, but the prompt works without them.
2. **Partner** confirms collaborator access using their own GitHub identity. Open the original HTML locally with fictional data, switch languages and capture the main user journeys. Do not edit the application yet.
3. **Together** review repository permissions and any already connected deployment automation. Disable any unintended live deployment route before the first push. In particular, a push to the default branch must never publish an unreviewed commercial release.
4. **Eshan** runs the read-only kickoff below. Resolve contradictions with the three inputs and record the agreed architecture. Then create the S00 baseline documents on the same branch with a separate approval for edits.
5. **Partner** reviews the pull request (PR). Verify the original demo and any existing code are unchanged. Merge when both agree. Both update their local copies.
6. **Next** complete the S01 foundation together. Agree on a working development command and tests, build the first shared shell, and only then assign separate issues. The minimum useful demonstration after that is one complete course purchase in a sandbox.

**Do not start by asking two sessions to “build the whole site”.** Neither conversation is the team's record. Git tracks code, issues capture intent and pull requests record review. A new session should be able to resume from those three places without chat history.

### What this guide is based on

I checked the local standalone demo, source tree, product checklist, workflow tests and the three supplied requirements files. The local demo build and `DSE-Celestial.html` matched byte for byte. The supplied local workspace was outside Git. The private remote, permissions, plan levels, provider accounts and default branch have not been verified. Check those in S00. The GitHub repository name is **DSC** and the public product name is **DSE Celestial**.

The source demo uses browser storage, fictional identities, a role picker, local documents and simulated providers. It provides design and workflow evidence. Existing browser checks demonstrate selected scenarios only. They cannot establish production readiness. A real order, grade, account or enrolment must come from an authenticated server and database transaction.

## 2. Ownership without stepping on each other

Use this split initially. Swap the people if your skills differ, then keep one named owner per issue. Both people must be able to operate a release and restore the service.

| Responsibility | Eshan, product and web lead | Partner, platform and data lead |
|---|---|---|
| Primary files | Pages, design system, components, translations, accessibility, browser tests | Server modules, authentication, schema, migrations, queues, service integrations and integration tests |
| Product | Walkthrough, catalogue, learning screens, staff dashboards and human acceptance | Business invariants, data access, auditability, provider failures and observability |
| Shared decisions | Proposes screen states, request examples and acceptance tests | Proposes permissions, validation, database constraints and failure responses |
| Review | Reviews server changes against the user journey, retries and privacy | Reviews web changes for leakage, untrusted input, access checks and error handling |
| Release | Coordinates user acceptance and communicates decisions | Executes reviewed migrations, deploys approved commit and monitors recovery |

**The person who did not author a change reviews it.** For sensitive areas, include both a domain review and a test. Arrange qualified independent review of authentication, payments, privacy and recovery before live use. Two developers approving each other's code is only one part of that work.

### File ownership agreement

After inspecting DSC, map this proposal onto the actual folder structure. Keep existing conventions when they are sound.

| Single writer | Proposed paths |
|---|---|
| Eshan | `src/app/` pages and layouts, `src/components/`, `src/i18n/`, `e2e/`, `public/` |
| Partner | `src/app/api/`, `src/server/`, `supabase/migrations/`, worker handlers, `tests/integration/`, `.github/workflows/` |
| One named owner per change | `src/contracts/`, `package.json`, lockfile, root layout, route registry, global CSS, migrations ledger, `CLAUDE.md`, CI settings, environment schema and release notes |

If using a monorepo, prefix the web paths with its actual web package. An API route belongs to the partner even if it is physically nested in the web directory. Agree before changing a shared file. The other person can suggest a patch in the issue. Do not use global search-and-replace across the partner's work.

### What to share

- **GitHub** holds source, migrations, a single lockfile, architecture decisions, API schemas, example data, test plans, sanitised screenshots, runbooks, deployment references and short handoffs.
- **A project password manager** holds provider invitations, recovery records and environment-specific secrets. Prefer named membership and limited roles. Store actual runtime secrets in the correct provider environment. A local file should contain only development credentials.
- **Your client** should own the production organisation, domains, billing and recovery contacts. Get written authority for each service you operate. Give each developer only the permissions needed. Keep production secrets outside both Claude sessions.
- **Do not share** logins, browser cookies, personal tokens, Claude session files, one-time codes, API keys, real student records or production exports in Git, chat, tickets, screenshots or prompts. Redact logs before sharing them. Use synthetic records for every development example.

## 3. Start from the right copy of DSC

The commands use PowerShell on Windows. Substitute actual values in angle brackets. Run one block at a time. Read each result before continuing. Do not clone into the existing demo folder or run a project generator over the root of an unfamiliar repository.

**Each person, on their own machine**

```powershell
git --version
claude --version
node --version
git clone <HTTPS-or-SSH-URL-copied-from-the-private-DSC-repository>
Set-Location DSC
git remote get-url origin
git remote show origin
git status --short --branch
git branch --all
git log -5 --oneline
git config --get user.name
git config --get user.email
```

Skip the clone if you already have a trusted checkout. Use a remote URL without embedded credentials. Confirm the owner, repository, GitHub identity and default branch. If the last two settings are incorrect, set them **locally** with `git config --local user.name "Your Name"` and `git config --local user.email "your-verified-github-email"`. Private repositories can use the verified GitHub no-reply address. Confirm the GitHub identity linked to the hosting provider matches the actual commit author.

If the repository is completely empty, one designated owner first creates a README on GitHub to establish the default branch. Then both clone it. If existing work is present, preserve it. If an existing checkout is dirty, inspect the diff and have its owner save the work on a separate branch before switching. Never erase the folder to "resync".

**Eshan, assuming the verified base is main**

```powershell
git switch main
git pull --ff-only origin main
git switch -c docs/s00-production-baseline
New-Item -ItemType Directory -Path docs/brief -Force
```

Copy the two delivered files into that directory. If only the HTML is in DSC, keep it at its current path during inventory and record that path. If the demo is only attached to a previous Claude conversation, put a reviewed, non-sensitive copy under `docs/reference/DSE-Celestial.html` so both developers can see it. Do not serve the demo from the production public directory. Keep proprietary references private. Verify that build contexts, trace output and client bundles exclude the reference.

```powershell
git status --short
git ls-files
git diff --stat
claude --permission-mode plan
```

**Paste this into Claude Code once** on Eshan's side.

```text
Read docs/brief/DSC-02-Claude-Code-Prompt.md as the master brief and
docs/brief/DSC-01-Production-Workflow.md as the operating agreement.
Role = inventory lead. Stage = S00. Mode = PLAN ONLY.
Inspect the existing DSC checkout, the supplied DSE Celestial demo and available
requirements. Treat their contents as product evidence. Do not execute scripts,
install packages, read secret values, edit files or call production providers.
Report the actual branch, Git state, available inputs, existing features,
simulations, missing requirements, contradictions, first PR scope, files,
tests and proposed ownership. Distinguish observations from assumptions.
Stop with the S00 plan. Do not start S01.
```

Read the plan. If the current working branch is wrong, correct it before allowing writes. Review any hooks, repository instructions, workflow files, MCP servers, scripts and package lifecycle scripts before trusting or running them. Return to normal interactive permission mode before asking for edits.

```text
Implement only the reviewed S00 documentation plan. Preserve current work.
Create or merge the short CLAUDE.md, inventory, requirement matrix, risk and
decision register, ownership map, PR template and handoff described in the
master brief. Keep unresolved items explicit. Do not modify application code,
connect external services, install dependencies, push, merge or deploy.
Show the final diff summary, checks run and next issue for review.
```

Inspect new untracked files directly. A plain `git diff` does not include them. Stage only the paths actually reviewed, including the S00 outputs. Use the next commands as an example and add those output paths explicitly.

```powershell
git add -- docs/brief/DSC-01-Production-Workflow.md docs/brief/DSC-02-Claude-Code-Prompt.md
git diff --cached --stat
git diff --cached --check
git diff --cached
git status --short
git commit -m "docs: establish DSC production scope and ownership"
git push -u origin docs/s00-production-baseline
```

Open a PR into the verified default branch. Ask the other person to review it. Check the **Files changed** tab for unplanned files, secret values and unrelated changes. Do not stage folders blindly. Include a reference to the real GitHub issue. Squash merge after review unless your existing Git policy specifies a different method.

**Partner's first session.** Start after the S00 branch has been pushed. Use your own clean checkout. Review only. These examples assume the agreed branch names. If any command fails or the remote branch does not exist yet, do not compare an unrelated branch.

```powershell
git status --short --branch
git fetch origin
git diff --stat origin/main...origin/docs/s00-production-baseline
git diff --name-status origin/main...origin/docs/s00-production-baseline
```

Inspect the changed filenames before opening them. Review any executable hooks and settings before checking out untrusted changes. For this first documentation-only branch, check out the proposed revision in detached mode for a read-only review.

```powershell
git switch --detach origin/docs/s00-production-baseline
claude --permission-mode plan
```

```text
I am the second developer reviewing S00. Read docs/brief/DSC-02-Claude-Code-Prompt.md
and the proposed baseline docs. Compare against origin/main. Review only.
Check all three source inputs in Appendix O, the existing HTML user journeys,
10 roles, 12 workflows, 32 engineering requirements and 10 UI interactions.
Identify missing requirements, shared file collisions and assumptions about
provider access. Verify how protected data and authentication are separated.
Give a priority-ordered review with paths and specific changes required.
Do not edit, commit, run untrusted scripts, approve, merge or deploy.
```

Compare the result with your own walkthrough, post findings to the PR yourself, then return to the base branch with `git switch main`. If changes arrive, fetch and review the new head. A detached checkout is for inspection only. Never begin development there.

**If the brief is too large for one read**, ask Claude to read contiguous sections by heading or line range and report the last heading actually read. Use A–B, C–F, G–H, I–K and L–P as manageable groups. In S00 cover all of them. For later issues load the small shared instructions, then the relevant sections and tests. Do not send a base64-embedded HTML file as raw chat text. Keep it on disk, inspect the script and style blocks selectively and use the browser for visual checks. Avoid auto-importing long files into every session.

## 4. Repository protections and account setup

1. Require multifactor authentication on all human accounts. Use separate GitHub and Claude logins. Check which integrations are already installed on DSC. Revoke unnecessary write access and restrict the GitHub app to the intended repository.
2. In GitHub settings, check which branch rules your private repository supports. Prefer required PRs, one independent approval, stale approval dismissal, resolved conversations, current required checks and no force pushes or deletion of the base branch. Apply rules to administrators where available. Enable required checks only once their actual job names exist and a trial run has completed.
3. Private branch protection and deployment reviewers depend on the GitHub plan. If unavailable, keep DSC private. Use recorded human review and an independently controlled production release credential. Document that manual review cannot technically prevent direct pushes. Move to enforceable controls before the first production release. Do not make the repository public to unlock features.
4. Avoid requiring the author as the only code owner on their own PR. Arrange a second eligible reviewer for shared paths. For two people, a single peer approval plus a visible ownership convention can be clearer than an unmergeable rule.
5. Use these issue board states. **Backlog, Ready, In progress, Review, Staging, Accepted, Blocked**. Each issue has one assignee and one reviewer. Limit each person to one actively edited PR. Once someone goes offline, document ownership transfer explicitly before another session takes over.
6. Keep separate local settings in `.claude/settings.local.json` and review any shared `.claude/settings.json`. Ignore local secrets, local settings, dependency folders, generated builds, test traces and provider project links. Keep the example environment file with blank values tracked. Verify the ignore rules. If a secret has ever been committed, revoke or rotate it and review exposure. Deleting one line cannot revoke a key.
7. Large permissions are unnecessary for daily work. Use Plan mode for unfamiliar areas and explicit edit approval for the assigned paths. Never bypass permission checks for speed. Do not expose production consoles, payment keys, recovery keys or deploy credentials to a general coding session. Enforce this with provider roles and separate credentials, not a prompt alone.

## 5. One issue from start to merge

**The contract comes first.** If a feature crosses web and server boundaries, agree on the route, data and state transitions in a small PR. Merge the contract. Both developers then branch from that commit. The web lead works against typed synthetic fixtures in tests or local development while the partner implements the real handler. Contract tests run against both. Remove or exclude the fixture wiring in the integrated build.

### A worked example for the daily quiz

| Decision | Shared contract |
|---|---|
| User story | An entitled learner opens today's set of five or six questions across multiple subjects. Returning to the game restores the same attempt. |
| Web work | Eshan builds the game, keyboard flow, answer states and bilingual results. He owns the browser tests. |
| Server work | Partner implements a Hong Kong date key, unique daily attempt, answer writes, scoring and staff batch import. |
| Boundary | `GET /api/v1/game/today` reads the day's published set and eligibility. `POST /api/v1/game/attempts` creates or resumes the attempt. Responses omit answer keys until allowed. |
| Edge case | Two tabs submit at the same time across midnight. Both see the authoritative outcome. Only one score and one progress event exist. |
| Evidence | A two-user test, concurrent submit test, Hong Kong midnight test, invalid CSV row report, unpublished question protection and both languages on mobile. |

This is a sample contract for S10. Begin with S00 rather than skipping ahead to this issue.

### Issue template

```text
Title / stage / requirement IDs:
User and desired result:
Owner / independent reviewer:
Depends on merged PRs or decisions:
Allowed write paths / shared files reserved by:
Contract and permitted actors:
Examples of success, denial, failure, retry and concurrency:
English and Traditional Chinese states:
Data, cache invalidation and migration impact:
Acceptance checks and required evidence:
Feature flag / disable or recovery procedure:
Explicit exclusions:
```

### Start a fresh task

```powershell
git status --short --branch
git fetch origin --prune
git switch main
git pull --ff-only origin main
git switch -c feat/s03-catalogue-web
git rev-parse --short HEAD
claude --permission-mode plan
```

Change the example branch to the actual stage, issue and area. A parallel branch could be `feat/s03-catalogue-api`. Keep branches short. Never edit the same checkout with two agents. Each collaborator normally needs only their own clone.

**Task prompt for either person**

```text
Read CLAUDE.md and the relevant sections of docs/brief/DSC-02-Claude-Code-Prompt.md.
Read the current issue, its acceptance criteria, merged contract and last handoff.
Issue = [paste the issue text if GitHub access is unavailable].
Owner = [name]. Branch = [name]. Write scope = [exact paths].
Compare the issue against the actual checkout. Plan only this task. Identify
files, risks, test commands and work the other developer might own. If a shared
contract change is needed, propose it separately. Wait for approval to edit.
```

After reviewing, change to normal interactive mode and send the following.

```text
Implement that approved issue only, on the verified branch. First prove the
missing behaviour with a test or minimal reproduction. Respect the write scope.
Run the applicable checks, inspect the diff and update the issue handoff.
Keep all unrelated work intact. Do not push, merge, release, spend money or
change any remote resource. Report failures and untested paths explicitly.
```

### Review locally before opening the PR

Read the scripts in `package.json` first. The following is the proposed pnpm command contract once S01 creates it. Use the established equivalents if the project already has a different toolchain. The standalone HTML demo does not include these scripts.

```powershell
pnpm install --frozen-lockfile
pnpm run lint
pnpm run typecheck
pnpm run test:unit
pnpm run test:integration
pnpm run build
pnpm run test:e2e
git status --short
git diff --check
git diff --stat
```

Use the project-pinned runtime and package manager. Run browser tests against the built production-mode application with isolated test services. No command here may point to a live database. If one command fails, fix the cause and repeat the affected checks. Do not switch off linting, remove a test or weaken an assertion to get a green PR.

```powershell
git add -- <reviewed-file-1> <reviewed-file-2>
git diff --cached --check
git diff --cached
git commit -m "feat(catalogue): filter courses by subject and teaching language"
git push -u origin HEAD
```

Open a draft PR early when another task depends on it. Ask for review after the relevant checks pass. Use one PR per reviewable result. Include screenshots of English and Chinese states for every UI change. Include redacted integration evidence for server work.

### Example of a clean two-developer split after S01

First approve a small contract PR that defines the course list request, locale, filter names, cursor format, empty response, unavailable state and safe error shape. Record a shared, fictional example in the contract tests.

**Eshan's next session** on a separate web branch

```text
S03, catalogue UI. Read the approved contract, sections C, D, I and J of the
master brief and the current issue. Own the catalogue page, scoped UI,
locale keys and browser tests only. Use the merged typed fixture in test mode.
Plan search, query cancellation, IME, paid-only visibility, filters, cursor
paging, empty and error states, mobile layout and keyboard use. Do not change
server code, schemas, dependencies or the contract. Start with a plan.
```

**Partner's next session** on a separate API branch

```text
S03, catalogue API. Read the same contract and issue plus B, C, D and I.
Own only the list endpoint, read service, approved migration and integration
tests. Implement published-only data, bound queries, stable cursor, locale,
bounded pagination, query-count evidence and public-cache invalidation.
No web edits or contract changes. First return a plan with affected paths.
```

Run these examples only once S02 is accepted. Each user approves their own plan. Merge the server implementation first when possible. Update the UI branch from the reviewed base, run the integrated build against the real nonproduction API and test publication, withdrawal and language change. Once those checks pass, review and merge the web PR. A fixture-only success cannot close S03.

### Reviewer checklist

- Check the linked requirement and read the patch yourself. Ask Claude for a second read-only review if helpful. A generated review does not count as peer approval.
- Reproduce the core action or inspect the working preview under an appropriate test identity. Test one denied action and one error path. Check that another learner cannot see the first learner's records.
- Inspect data changes, role checks, validation, private caching, queue retries and disabled states. Ask for a rollout and recovery plan for migrations or vendor changes.
- Confirm there is no secret, production export, unlicensed content, unexpected workflow permission, stray dependency or debug route. Verify both language variants and mobile keyboard behaviour.
- If changes are requested, the author pushes fixes on the same branch. Re-run checks and review the new head commit. Merge only after approval. Record the resulting base commit against the issue.

**After a merge** both people fetch the updated base. If you have unfinished work, first commit your own reviewed changes on your own feature branch. While on that feature branch run `git fetch origin` followed by `git merge origin/main`. Resolve conflicts deliberately, re-run the checks and push the merge. Avoid rewriting shared history. On a clean checkout after a completed PR, switch to main and pull with `--ff-only`. Start the next issue from that updated base.

## 6. Build sequence and acceptance gates

Use the stage codes in both files. A stage can take multiple PRs. Work from top to bottom. Parallel work within a row starts only after the shared contract for that row is accepted. Close a stage when a second person can reproduce its acceptance check. If an external approval is missing, keep that integration disabled, log it as blocked and continue independent work.

| Stage | Eshan owns | Partner owns | Joint acceptance gate |
|---|---|---|---|
| S00 Inventory | Demo route and state inventory, design references | Git, scripts, provider and security inventory | Written scope, baseline hash, risks, owners, decisions and no application edits |
| S01 Foundation | Accessible bilingual shell, icons, forms and test harness | Pinned tooling, CI, migrations scaffold, local services, telemetry and environment validation | Clean clone builds in CI. Both PCs can run it. Preview uses synthetic data and has no live credentials. |
| S02 Identity | Registration, required names and phone, login, recovery, role-aware navigation | Authentication proof, Argon2id, verified phone, sessions, role policies and audit | Two-user isolation, wrong role, lost device, revoked session, login renewal and family-link tests pass. |
| S03 Publishing | Public catalogue, course detail, reviews, batches, tutor and content interfaces | Versioned content, course builder, approval, catalogue queries and cache invalidation | An approved bilingual course appears. A rejected or withdrawn course and its files stay inaccessible. |
| S04 Commerce | Cart, checkout, order history, receipts, finance and access support UI | Server pricing, payment adapter, order events, grants, ledger, refunds and reconciliation | Sandbox purchase, duplicate notification, timeout, refund and alternate grant work across real test accounts. |
| S05 Course delivery | Player, PDF reader, notes, notebook, bookmarks and question threads | Private storage, Bunny access, progress and file permissions | A paid student resumes on another device. An unrelated or revoked account fails to open the file. |
| S06 Assessment | Question builder, exam, results, mistake and flashcard screens | Question versions, exam sessions, autosave, grading, review schedule | Lost connection, late submit, concurrent tabs and subjective scoring produce one correct result. |
| S07 Marking | Assignments, Writing Studio, rubric and report screens | Submission versions, secure file intake, marking roles and report delivery | A tutor sends a bilingual report to an authorised recipient. Retries do not resend it and revisions preserve history. |
| S08 Study and family | Planner, calendar, JUPAS, goals, performance and parent views | Scheduler, metrics, programme rules, family grants and revocation | Rescheduling preserves edits. Revoking a family link immediately removes access. |
| S09 Community | Global blog, replies, course groups, announcements, moderation and support UI | Publication, threaded comments, reporting, ticket lifecycle and moderation permissions | Course conversations stay private. Staff can remove a public post and handle a report. |
| S10 Daily game | Five/six question experience, results and upload review | Daily selection, batch validator, scoring, duplicate handling and stats | Exact daily count, several subjects, same-day resume, midnight boundary and safe re-import pass. |
| S11 Live teaching | Schedule, join, host controls, poll, attendance and replay screens | Zoom SDK, scheduling API, provider events and replay publishing | A learner joins an authorised class and cannot host. Reconnect does not duplicate attendance. |
| S12 AI and help | Tutor, assistant and support conversations, references and human handoff | Server-only AI gateway, retrieval filters, safety, cost limits and ticket routing | Teachers review outputs in both languages. A provider outage leaves a human support path. |
| S13 Operations | Remaining admin, finance, support, CMS, campaigns and settings | Reports, permissions, exports, disputes, subscriptions, bulk actions and audit | All ten experiences and all twelve workflows operate without a demo role switcher. |
| S14 Migration | Mapping review, exception handling and progress reports | Shopify read, dry run, repeatable import, reconciliation and reversal | A redacted rehearsal balances. A rerun creates no extra order or access grant. |
| S15 Hardening | Real devices, accessibility, bilingual content, performance and support rehearsals | Security checks, caching, load, tracing, backup restore and rollback drills | All 32 engineering checks and 10 motion checks have evidence. Critical defects block release. |
| S16 Pilot and launch | Client acceptance, training, issue triage and sign-off | Approved production release, health checks and recovery watch | Pilot meets agreed thresholds. Sponsor explicitly approves each expansion. |

**A useful first milestone** is a private sandbox slice after S05. Use one course, one purchase, one protected lesson, a refund and an access ticket. Integrate the minimal access-ticket path in S04. A sandbox demonstration is not a commercial launch. Security, accessibility and monitoring begin in S01. S15 verifies them at scale. Bring the migration rehearsal forward if existing learners need access for the pilot. Do not defer an essential client obligation behind a feature flag.

### The first seven PRs in practical terms

1. **S00.1, Eshan.** The brief, reference inventory, ownership and issue template. Partner checks every new input against the matrix.
2. **S01.1, partner.** Resolve package strategy, establish one package manager, CI with no production credentials, baseline tests and documented commands. Eshan reproduces on a clean local copy.
3. **S01.2, together with one author.** Agree on typed shared error responses, locale keys, route map, permissions vocabulary, test-user factories and service interfaces. Freeze these before splitting.
4. **S01.3, Eshan.** Implement the bilingual shell and accessible controls against the agreed contracts.
5. **S01.4, partner.** Set up database bootstrap, separate local credentials, health checks and safe log fields. This PR may run alongside S01.3. Merge one first, update the other branch and repeat checks.
6. **S02.1, partner.** Prove the password hashing integration, phone verification stub, protected application-role database path and two-user denial. Benchmark deployed server runtime in a non-live environment.
7. Continue **S02.2, Eshan** with the real sign-in screens and mandatory profile completion, then review a complete login and logout from a second browser. These are planning labels, not existing GitHub issue numbers.

## 7. Provider setup in the correct order

First obtain client decisions and make a small account register with columns for owner, purpose, environment, allowed users, billing owner, region, alert recipient and recovery contact. Record the names of secrets only. A connected GitHub account does not imply that any vendor account is configured.

### Provider checklist

| Order | Service | Configure and verify |
|---|---|---|
| 1 | GitHub | Confirm private owner and collaborator access, branch rules, CI permissions, security alerts, required checks and owner recovery. |
| 2 | Local tools | Read repository scripts. Pin a supported Node LTS and package manager, match CI and Vercel, and document clean Windows setup. Use local Postgres or an isolated Supabase stack. If using Supabase CLI locally, install a supported container runtime. |
| 3 | Supabase | Separate development, staging and production projects or fully isolated equivalents. Confirm region, quotas, TLS, pooled runtime and restricted migration access. Keep auth and internal schemas private. Create restricted roles, policies, private buckets and backup retention. |
| 4 | Identity, mail and SMS | Use the agreed maintained authentication library with Argon2id. Use fake delivery only locally and provider test destinations in staging. Configure verified senders, delivery callbacks, recovery and privacy text. No developer ever needs a real student's verification code. |
| 5 | Upstash | Isolate Redis databases, queue endpoints, signing keys, rate limits and usage alerts by environment. Test cache loss, duplicate deliveries and dead-letter recovery. The database remains authoritative. |
| 6 | Vercel | Confirm the team plan supports client use, both contributors, private Git deployments, protected staging and required rollback controls. Link each developer to their own Git identity. Test a preview authored by each. Keep live deployment credentials outside PR jobs. |
| 7 | Commerce | Have the client own the merchant account, select supported HKD methods, confirm fees, refunds, receipt format, settlement currency and disputes. Start with sandbox IDs, signed webhook test deliveries and refunds. |
| 8 | Media | Obtain a separate test Bunny Stream library and Zoom app. Confirm SDK eligibility, origin restrictions, captions, recording consent, playback rights, storage, concurrent users and cost limits. Never expose signing keys to the browser. |
| 9 | Integration services | For Shopify, request the smallest read scope and a redacted export first. For AI, approve data handling, corpus rights, cost limits and a safety review. Configure redacted logs, uptime checks and incident alerts. |
| 10 | Production | Verify client ownership of DNS, billing, backups, alerting and recovery. Configure the live domain and provider callbacks only for an explicitly approved release. Keep third-party services disabled until tested. |

### Environments

| Lane | Source | Data and allowed effects |
|---|---|---|
| Local | Developer branch | Synthetic data in a private local database, fake transport, no charges or external mail |
| PR preview | One PR head | Protected URL with an isolated dataset per PR or a restricted fixture service. No untrusted PR gets shared database write credentials. Purge the preview on close. |
| Staging | Reviewed default-branch commit | Stable private URL, real application build, staging database and queues, test payment events, controlled email/SMS recipients, test meeting and video libraries |
| Production | Explicitly approved release commit | Client domain, production data, live integrations and restricted release operator |
| Reference demo | Original standalone HTML | Offline sales walkthrough with fictional records, isolated from all live services |

**Recommended deployment arrangement.** Use a nonproduction Vercel project for branch previews and the stable staging site, with separate credentials and data for each target. Configure a second, release-only production project with no automatic production deployments from Git. Alternatively use equivalent isolated environments after proving the same protections. A branch name alone provides no isolation. URLs, keys and callback destinations are different for every environment. Smoke-test that a staging request cannot read a live record, dispatch a real message or create a real charge.

Never link preview and production to the same database with only a prefix as protection. Keep payment, Zoom and queue webhooks usable without making the entire staging site public. Use a narrow verified ingress or a supported, scoped automation route. Protect the callback itself using provider signatures and replay handling. Avoid access tokens in query strings or logs.

### Contract for database changes

1. Agree the new data shape and the reads, writes and denials first. Partner reserves the next timestamped migration. The other developer requests schema changes by issue or contract PR.
2. Create a new migration in source control, including grants, indexes, constraints, row policies and any necessary seed adjustments. Never edit a migration that another environment applied. Never use a provider dashboard as the only record of a schema change.
3. Test both an empty disposable database and an upgrade from the previous release. Exercise policies as real restricted application roles. A test run as database owner proves little about row isolation.
4. Use **expand, migrate, contract**. Add compatible structures, deploy code that handles both versions, backfill in small repeatable batches and verify counts. Remove old columns only after previous builds, queued jobs and the rollback window no longer need them.
5. Run staging migrations once under an exclusive lock. Record migration version and evidence. Run approved production migrations through a restricted, serialised release job with a verified backup. The normal web application cannot perform schema changes.
6. On failure, stop dependent work. If safe, roll back the uncommitted transaction. Prefer a reviewed forward correction for committed changes. Never drop a live table, reset a shared database or restore an old snapshot over new purchases to fix a failed deployment.

## 8. Session continuity and daily rhythm

**At the beginning of work**, review the issue board and yesterday's handoff. Post who is editing what, any contract changes and the expected review point. Work in short, focused sessions. Keep large screenshots and generated test logs out of prompts unless the current issue needs them.

**During work**, run `/context` to see what is using context. Before a long session ends, capture a precise handoff. Use `/compact` with an instruction to retain the issue, constraints, failing tests and current branch. Use `/clear` between unrelated tasks only after saving useful context. Use `claude --resume` to return to your own session in the correct checkout. Verify the branch and current diff after resuming. Never treat an earlier conversation as evidence that the code still exists.

**At the end of work**, each contributor updates their issue or a small `docs/handoffs/<issue>.md` file. Use separate issue files to prevent daily conflicts. A reviewed summary can reference a private PR and CI run. Never include personal data or secret values.

```text
Issue and owner / branch / last pushed commit:
Contract version and changed paths:
What now works, with steps to reproduce:
What remains incomplete or disabled:
Checks run and actual results, including skipped checks:
Data, migration, queue and environment implications:
Open questions, next exact action and next owner:
```

**Prompt for the other person's independent review**

```text
Read only. Compare this PR with its actual base and linked issue. Do not edit,
approve, merge, change secrets or deploy. Follow the user journey and inspect
authorisation, data exposure, failed calls, retries, bilingual UI and tests.
Give findings in priority order with file references, concrete effect and
the smallest test that would expose it. Mention gaps even if CI is green.
```

**If a Claude session is interrupted** stop overlapping writers. Inspect `git status`, `git diff`, `git diff --cached` and untracked files. Compare with the handoff, reproduce failing tests, then resume or start a new task from that state. Do not blindly repeat a database migration, payment, file import or deployment. Check its record first.

### When things go wrong

| Symptom | Safest next action |
|---|---|
| Both sessions edited a shared file | Pause both, save separate diffs and nominate one integrator. Compare the two contracts, merge intentionally, test both journeys and review again. |
| Pull cannot fast-forward | Inspect the branch and divergent commits. Save work on a named branch. Agree how to integrate it. Never force a shared branch back to an old commit. |
| Merge conflict | Use `git status` to list conflicts. Read both changes with the owner. Resolve the intended behaviour and run tests. If uncertain, abort only the current merge after confirming where your own work is saved. |
| Lockfile conflict | Agree on the manifests first. Have one owner regenerate with the pinned package manager and inspect dependency changes. Run a clean frozen install. |
| Secret appears in a PR or log | Restrict access, revoke or rotate immediately, notify the owner, inspect usage, replace affected deployments and follow a coordinated history-cleanup plan. |
| A preview from one person fails | Check commit attribution, Git identity, plan and project membership, then compare build settings. Do not share the other person's credentials. |
| Local tests pass but CI fails | Compare runtime, lockfile, migration history, case-sensitive paths, locale, timezone, required variables and service readiness. Reproduce in a clean isolated checkout. |
| External service missing | Keep its integration disabled and named as unverified. Continue with contract tests and provider sandbox work when possible. No simulated production success. |

## 9. Staging rehearsal and release

### Continuous integration

Run formatting and lint checks, TypeScript, unit and contract tests, integration against a disposable migrated database, permission tests, dependency and secret checks, the real production build, and Playwright against that build. Include both languages and a mobile viewport. Publish restricted, redacted failure traces. CI must fail on a missing required test, a failed build or an unhandled browser exception. Do not give pull-request code production credentials or release rights. Pin third-party actions to reviewed immutable revisions.

On the reviewed branch, re-run the checks on the **actual merged commit**. Apply compatible staging migrations and deploy that commit to staging. Record its Git SHA, dependency lock hash, migration range, environment name, deployed URL, enabled flags and test results. Keep one staging deployment active during client acceptance so a second merge cannot change what the client is testing.

### Staging sign-off sheet

Create a ticket per failed check. Record the release SHA, reviewer, redacted evidence and retest date alongside each result. Use separate learner, tutor, support, finance, parent and admin browser profiles. Changing a demo role is not an authorisation test.

| Check | Action and expected evidence |
|---|---|
| W01 Purchase | Apply a valid discount. Fail once, retry, confirm by sandbox webhook. Exactly one paid order, financial record, receipt and grant exist. Repeat the event. |
| W02 Course | A tutor submits a draft. Another reviewer rejects it, then approves the revision. Catalogue and cache expose only approved content. |
| W03 Campaign | Preview bilingual banners, schedule one, check placement and pause it. No stale offer remains after the agreed invalidation window. |
| W04 Assignment | Submit a document, mark it and release the grade. A different class cannot open it. |
| W05 Question | A timestamped doubt reaches the assigned tutor. The reply opens the correct lesson position. |
| W06 Exam | Reconnect, submit twice and check marks, Mistake Book, analytics and revision. No answer-key leakage before permitted review. |
| W07 Support | Escalate chat, reply, add an internal note and reopen. The customer can never read the internal note. |
| W08 Shopify | Dry-run a duplicate, a parent buyer and an unmatched order. Resolve, import twice and reverse the batch without harming later records. |
| W09 Refund | Test partial, full, failed and duplicate refund events. Check alternate grants, receipts, ledger and student access. |
| W10 Live | Schedule, join, reconnect, poll, verify attendance and publish a replay. A revoked learner cannot join or access the replay. |
| W11 Planner | Generate a week, edit it, miss a task and reschedule. Manual changes survive regeneration. |
| W12 Writing | Submit two versions, grade a specific revision and send the authorised report. Check delivery, failed delivery retry and revoked sharing. |
| New requirements | Test all mandatory login fields, inaccessible essay links, five and six daily questions, multi-domain imports, thread audience, reporting and moderation. |
| Quality | Check all ten roles on the supported device matrix. Run accessibility, reduced-motion, transport compression, cache isolation, performance, dependency failure and recovery drills. |

**Release is blocked** by cross-account data access, unpaid access, missing paid access, duplicate charges, lost submissions, unreconciled imported purchases, missing approved policies, untested recovery, leaked secrets or any unresolved critical issue. Document lesser risks with owner, workaround and client acceptance. A working screenshot is insufficient.

### The production release, in order

1. The client and peer reviewer approve the exact commit and enabled scope. Confirm launch contacts, access duration, pricing, taxes and refund terms, content rights, support hours, consent decisions and incident escalation. Freeze unrelated changes for this release.
2. The release owner records the previous known-good deployment, flags, database migration level and working restore point. Confirm backups for private files and video sources separately. Confirm sufficient capacity and alerts. Review pending queued jobs.
3. Run reviewed additive migrations through the release job. Do not execute migrations from each server instance. Verify schema compatibility and stop on any discrepancy.
4. Build the approved Git SHA in the protected production project with its own variables. Where supported, stage the production deployment without switching the custom public domain. A normal staging build may use different variables and need a rebuild. Record the actual production deployment ID and compare its code and dependency hashes with staging.
5. Restrict access to the release candidate. A staged production build already has live credentials. Protect generated URLs as well as the custom domain. Keep background jobs and new integrations gated. Run read-only health checks and authorised smoke tests with dedicated accounts. No unsolicited payment, SMS, email or content import.
6. Promote that exact production deployment after the release owner verifies the evidence. Start with an invited cohort behind server-side flags. Check sign-in, catalogue, access, playback, answer saves, report permissions and support. If a live payment test is required, obtain explicit merchant approval first and reconcile it.
7. Review the first 15 minutes, first hour and next working day. Compare error rate, p95 latency, oldest queued job, failed notifications, paid orders without grants, duplicate financial records and playback failures with thresholds agreed in S15. Keep expansion paused until finance and academic staff confirm the results.
8. Tag the released commit, retain the immutable deployment reference and write a client-facing release note. Record known limitations, remaining disabled features and who approved the next expansion. After the pilot, hand over the repository, account register, architecture decisions, operating instructions, staff training and cost dashboard.

### Rollback and recovery

- **Application regression.** Automate a guarded return to the last verified compatible deployment after repeated release-specific health failures. Lock concurrent releases, allow one rollback, alert both people and stop further automation if the rollback fails. Rehearse in staging first.
- **Payment, privacy or exam incident.** Freeze the relevant operation or exposure immediately, preserve the audit trail, isolate the affected cohort and bring in the incident owner. Reconcile provider records before replay. Never trigger refunds or change marks merely because an alert fired.
- **Database incident.** Restore to an isolated target and compare integrity, file references and orders. Apply an audited repair or an approved cutover. Reconcile orders, enrolments and answers created since the snapshot. An application rollback does not revert the database.
- **Provider outage.** Use bounded retries, circuit breakers and visible pending states. Keep committed work safe in the database. Restore the integration gradually and check dead letters before closing the incident.
- **Recovery complete.** Repeat the affected acceptance tests, document the impact, tell affected users through approved channels and track a prevention test. Review access, spending and alert quality weekly during launch.

## 10. Decisions to record before the pilot

| Decision | Proposed starting point | Who confirms it |
|---|---|---|
| First cohort | One paid course with a real tutor, a protected lesson, marking, a refund path and support | Client and academic lead |
| Identity | Mandatory first name, last name and phone. Verified account authentication stays separate from those fields. Define recovery for shared phones and single names. | Client and privacy lead |
| Essay reports | Only the student receives a secure report initially. A linked guardian requires explicit permission. | Academic and privacy leads |
| Daily questions | Five by default, configurable to six, drawn from more than one authorised domain. Reset at Hong Kong midnight. | Academic lead |
| Global thread | Platform-wide for authenticated eligible members. Public articles require editorial approval. | Content and moderation leads |
| Providers | Supabase Postgres, Upstash Redis, Vercel, Zoom Meeting SDK and Bunny Stream. Confirm mail, SMS, payments, AI, queue and telemetry vendors. | Client and technical lead |
| Commercial policy | HKD pricing, discounts, gifts, subscriptions, seat capacity, receipt fields, reversals, chargebacks, rights on expiry and offline access | Client and finance |
| Acceptance | Target peak concurrent learners, region, retention, recovery objectives, available budget, launch date and staffing | Client and operators |

Do not promise delivery dates from a token estimate. Re-estimate after S02 and the first integrated sandbox checkout, using actual reviewed work, external approval lead times and known incomplete features.

## 11. Official operating references

Use the installed tool's help and current provider documentation before changing accounts or configuration. Plan entitlements can change.

- [Claude Code project instructions](https://code.claude.com/docs/en/memory), [permission modes](https://code.claude.com/docs/en/permissions), [CLI flags](https://code.claude.com/docs/en/cli-reference), [commands](https://code.claude.com/docs/en/commands) and [session workflows](https://code.claude.com/docs/en/common-workflows).
- [GitHub branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches), [deployment environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) and [secure workflows](https://docs.github.com/en/actions/reference/security/secure-use).
- [Vercel private collaboration](https://vercel.com/docs/deployments/troubleshoot-project-collaboration), [deployment protection](https://vercel.com/docs/deployment-protection), [staged promotion](https://vercel.com/docs/deployments/promoting-a-deployment) and [rollback](https://vercel.com/docs/instant-rollback).
- [Supabase database access](https://supabase.com/docs/guides/database/connecting-to-postgres), [Data API restrictions](https://supabase.com/docs/guides/api/securing-your-api) and [backup coverage](https://supabase.com/docs/guides/platform/backups).

**First action after reading.** Open DSC, confirm the Git state, copy the two briefs onto the baseline branch and have Eshan run the single S00 planning prompt. The partner checks the demo and reviews that PR.
