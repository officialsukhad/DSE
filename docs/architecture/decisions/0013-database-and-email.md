# 0013 Neon for the database, Cloudflare for email

Status: Proposed, 26 December 2026. Eshan Jain asked for better choices than Supabase and Resend, after seeing their free limits. Prices and limits were read in each provider's own pages that day.

## Decision

- **Database: Neon**, in Singapore, with Postgres 17. One project for staging and another for production.
- **Email: Cloudflare Email Sending**, called from the Worker. If it falls short in the check below, use Brevo.

Nothing already built is lost. The app uses plain Postgres through `pg`, and emails are still written to files, so no code names either company. The folder `supabase/migrations/` keeps its name, because renaming it changes nothing that matters.

## Database

| | Neon | Supabase |
| --- | --- | --- |
| [Free](https://neon.com/docs/introduction/plans) size | 1 GB for each project | [500 MB](https://supabase.com/pricing) for each project, 2 active projects |
| When nobody uses it | Sleeps after 5 minutes and [wakes by itself](https://neon.com/faqs/cloud-postgres-services-scale-zero-data) in a few hundred milliseconds | Pauses after a week, and someone must restore it by hand |
| Free limit that can stop it | 100 compute hours a month, which is 400 hours awake at the smallest size. Then it stops until the next month. | None on hours |
| Going back after a mistake, free | The last 6 hours, and one manual snapshot | Nothing |
| First paid step | Pay for use, no minimum. Neon's own example for a small app is [$16 a month](https://neon.com/pricing). | From $25 a month |
| Going back after a mistake, paid | Any moment in up to 7 days. The default is 1 day, so raise it. | Daily backups for 7 days. Any moment costs $100 a month more. |
| Encrypted connection | Uses [public certificates](https://neon.com/docs/connect/connect-securely), which our check should already accept | Needs [its own certificate](https://supabase.com/docs/guides/platform/ssl-enforcement), which our settings do not support yet |
| Nearest region | [Singapore](https://neon.com/docs/introduction/regions). It has none in Hong Kong. | [Singapore](https://supabase.com/docs/guides/platform/regions), Tokyo and Seoul. It has none in Hong Kong. |

Supabase is still better in two ways. Its paid price is fixed, and it includes file storage and sign-in. We built our own sign-in, and choose private file storage in S05.

Others looked at:

- [Prisma Postgres](https://www.prisma.io/pricing): 2 GB free, but it counts every operation, and our restricted roles were not confirmed there.
- [Aiven](https://aiven.io/docs/products/postgresql/concepts/pg-free-tier): 1 GB free, but only 20 connections with no pooling, and it may switch off a quiet database.
- [PlanetScale](https://planetscale.com/docs/postgres/pricing): from $5 a month, with no free plan listed.

What to take care of:

- **Create our three roles with SQL, never in Neon's console.** Roles made in the console [can ignore row policies](https://neon.com/docs/manage/roles).
- Nothing may call the database every few minutes on the free plan, such as an uptime check on `/api/v1/health`. It would never sleep, and would use up the month's hours.
- Use the direct address with Hyperdrive and the pooled one without it. Turn Hyperdrive's caching off.
- The region cannot be changed later.

## Email

| | Free | First paid step | Notes |
| --- | --- | --- | --- |
| [Cloudflare](https://developers.cloudflare.com/email-service/platform/pricing/) | Only to addresses confirmed in our own account | 3,000 a month included in the $5 Workers plan, then $0.35 for each 1,000 | No new company and no key. Still marked beta. New accounts have [a daily limit](https://developers.cloudflare.com/email-service/platform/limits/) that Cloudflare does not publish and raises over time or on request. |
| [Brevo](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan) | 300 a day | [From $9](https://help.brevo.com/hc/en-us/articles/208589409-About-Brevo-s-pricing-plans) for 5,000 a month | Every free email says "Sent with Brevo". Removing that costs extra. |
| [Resend](https://resend.com/docs/knowledge-base/what-is-resend-pricing) | 100 a day, 3,000 a month | $20 a month for 50,000 | Established, with a simple connection |

Cloudflare fits because the $5 plan is already needed for sign-in (record 0012). The site sends no email before that day, so its free limit does not matter. Whichever we use, students should get email from a domain of our own. Cloudflare's service needs that domain to use Cloudflare DNS.

**Check before sign-in opens:** read the daily limit in Cloudflare's dashboard, ask for more if it is under 300, and send a code to Gmail, Outlook, Yahoo and iCloud addresses. If the limit stays under 300, or codes arrive late or as spam, use Brevo instead. Only the last step of sending differs, so changing is small.

## Not tested

No account exists yet, so nothing was run on Neon, Cloudflare Email or Brevo. Whether emails arrive promptly is not known for any of them.
