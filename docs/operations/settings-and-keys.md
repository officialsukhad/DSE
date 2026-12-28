# Settings and keys

Never paste a key into chat, an issue, a file or a screenshot. Type it only into the page of the company that asks for it. `.env.example` explains each setting.

## Changing a key

**Order: make the new one, put it in, check, and only then delete the old one.** If the key was leaked, delete the old one first, and accept that the site stands still for some minutes.

1. Make the new key at the company, with no more rights than the old one.
2. Put it into the secret settings of the hosting. Do it for staging first. Never use the same key in both.
3. Open the page Integrations and press Check, or open `/api/v1/health` for the database.
4. Delete the old key at the company.
5. Write down the day and who did it, never the key.

| Key | What happens when it changes |
| --- | --- |
| `AUTH_SECRET` | **Everybody is signed out**, and codes that were just sent stop working. An open cart has to be looked at again. Nothing is lost. |
| `SECOND_STEP_SECRET` | **Every member of staff has to set up their authenticator app again.** Only if it leaked. |
| The passwords in the five database addresses | Change the password in the database with `\password dse_request` in `psql`, which keeps it out of the logs, then the setting at once. The site cannot read data in between. |
| `RELEASE_DATABASE_URL` | Only releases need it. It is in GitHub, Settings, Secrets and variables, Actions, once with `_STAGING` and once with `_PRODUCTION` at the end. |
| `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Upstash changes them one after the other. The site takes both, so put in the new pair within that time. |
| `BUNNY_TOKEN_KEY` | Videos that are open stop at their next part. A reload helps. |
| `FILES_KEY_ID`, `FILES_SECRET` | Uploads that are under way fail once. |
| `SHOPIFY_CLIENT_SECRET` | Only the move from the old shop. Take it out when the move is over. |

**Going back to an older version may bring its older settings back**, depending on the hosting. After a change of keys, make a new release before you count on the way back.

## Who owns which setting

| Settings | Who | Notes |
| --- | --- | --- |
| `APP_ENV`, `APP_ORIGIN`, `RELEASE_SHA` | Eshan (hosting) | The release job is to set the last one. |
| `VISITOR_ADDRESS_HEADER` | Eshan (hosting) | The header in which the hosting itself writes the visitor's address. Never one that a visitor can send, because the limits on guesses count by it. |
| `DATABASE_URL`, `AUTH_DATABASE_URL`, `PAYMENTS_DATABASE_URL`, `JOBS_DATABASE_URL`, `RELEASE_DATABASE_URL` | Sukhad (data) | Five roles with different rights. Never put one in place of another. |
| `AUTH_SECRET`, `SECOND_STEP_SECRET` | Sukhad | Different in each place. Keep a safe copy of the second. |
| `FILES_…`, `UPSTASH_…`, `QSTASH_…`, `OTEL_…` | Eshan has the accounts, Sukhad connects them | `FILES_ENDPOINT` is needed for the build too, or browsers refuse to send files. |
| `BUNNY_…` | Eshan has the account, Sukhad connects it | |
| `EMAIL_DAILY_LIMIT` | Sukhad | Below what the plan of the email company sends in a day |
| `RECEIPT_ISSUER` | The client gives it, Sukhad puts it in | Without it, nothing is sold. |
| `REGISTRATION_OPEN` | The client decides, Sukhad puts it in | Needs the published terms and the privacy page. |
| `LAUNCH_GATE` | Sukhad | Always on in production, whatever it says. |
| `SITE_FIGURES` | Sukhad | Leave it on. |
| `GIFTS`, `GROUP_PLACES`, `SCHOOL_LICENCES`, `SUBSCRIPTIONS`, `REFERRALS`, `AI_ALLOWED`, `AI_PROVIDER`, `STAFF_HELP` | The client decides, both partners agree | Off. Each needs its own words, prices and policy first. |
| `SHOPIFY_STORE`, `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | The owner of the shop makes the key, Sukhad puts it in | Only to read, and only during the move. |
| `SIMULATED_MESSAGES_DIR`, `LOCAL_FILES_DIR`, `SIMULATED_AI` | Nobody | Only on your own computer. Production refuses to start with them. |

The limits for alerts, the maintenance, holidays and texts are on the site's own pages, not here.
