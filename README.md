# Accura Watch

**Open-source, MCP-native dashboard for all your sites.** See at a glance, for every site you run:

- **Google Search Console** (priority): clicks, impressions, CTR, average position with period-over-period deltas, top queries and pages, winners and losers
- **Domain SEO without an Ahrefs plan**: organic keywords, estimated traffic, backlinks and referring domains via a hosted [OpenSEO](https://openseo.so) account (a monthly credit cap, few calls), plus the free Ahrefs Domain Rating endpoint and a free [Open PageRank](https://www.domcop.com/openpagerank/) score
- **Analytics** from **PostHog**: visitors, pageviews, top pages and referrers
- **Health**: uptime, latency, TLS certificate expiry
- **Sentry**: unresolved issues, error events per day and top issues

Sites are **not hardcoded**. Import them from Search Console in one click, or add any domain from the UI or through your AI agent. PostHog and Sentry projects are **auto-matched** by name.

Every metric and every action is exposed over **MCP** (and a mirrored REST API), so Claude, Cursor, ChatGPT and other clients can answer questions like *"which pages lost clicks this month, and are they throwing errors?"*

MIT licensed.

---

## Stack

Next.js 15 (App Router) · React 19 · Tailwind 4 · Prisma + Postgres · Better Auth · zod. No chart library (hand-rolled SVG) and no MCP SDK (a small spec-compliant JSON-RPC server).

## Quick start

```bash
git clone https://github.com/silentdany/accura-watch && cd accura-watch
cp .env.example .env        # set DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL, CRON_SECRET
npm install
npx prisma db push
npm run dev
```

Open http://localhost:3000 and create the owner account. The first sign-up becomes the owner and sign-up closes after that; set `OWNER_EMAIL` to pin it to a specific address. Then:

1. **Settings → Google Search Console**: *Connect with Google* (needs `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`) or paste a service-account JSON key.
2. **Sites → Import from Search Console**: tick the properties you want.
3. **Settings**: add PostHog (personal API key), Sentry (auth token + org), OpenSEO (API key + monthly cap) and/or Open PageRank. Click **Auto-match projects** on the Sites page.
4. **Settings → MCP & API**: create a token and connect your agent.

### Upgrading from v0.1 (`Site.config` + `MetricSnapshot`)

On Vercel, nothing to do: the build runs `scripts/db-sync.mjs`, which detects the old schema, moves existing sites and their Sentry/GSC mappings to the new columns and drops the old snapshot table. Elsewhere, run `npm run db:sync` once. Users and sessions are untouched, and history is backfilled on the first sync.

### Deploy on Vercel

1. Import the repo and set the env vars from `.env.example`.
2. Deploy. The `vercel-build` script syncs the database schema (`scripts/db-sync.mjs`) before building. Additive changes apply automatically; a destructive change fails the build instead of dropping data. Only production builds (`VERCEL_ENV=production`) sync it; preview and development builds skip without connecting, so a preview never changes the production schema. Run by hand outside Vercel, `npm run db:sync` syncs as before.
3. `vercel.json` schedules `/api/cron/collect` hourly. The **Vercel Hobby** plan only allows daily crons, so either upgrade or enable `.github/workflows/collect.yml` (set the `WATCH_URL` and `CRON_SECRET` secrets and the `ENABLE_COLLECT_WORKFLOW=true` variable). Any external cron hitting the endpoint with `Authorization: Bearer $CRON_SECRET` also works.

Every response sends `Content-Security-Policy` (no `'unsafe-eval'`; `'unsafe-inline'` is required for Next.js inline scripts; `form-action 'self'` everywhere except `/oauth/authorize` and `/oauth/decision`, where it is omitted so the consent form can return to a loopback or app-scheme client), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Strict-Transport-Security` (same value as Vercel: `max-age=63072000; includeSubDomains; preload`).

## Data collection

`/api/cron/collect` is safe to call as often as you like. Each (site, source) pair has its own cadence, so APIs aren't hammered and OpenSEO isn't paid for twice:

| Source | Cadence | Backfill on first sync | Stored |
|---|---|---|---|
| Uptime | every run | — | status, latency, TLS expiry (90 days kept) |
| Sentry | ~1 h | 90 days | daily error events, unresolved count, top 10 issues |
| PostHog | ~2 h | 180 days | daily visitors/pageviews, 7/28/90-day uniques, top pages, referrers |
| Search Console | ~6 h | 16 months | daily clicks/impressions/position, top 50 queries & pages vs previous 28 days |
| Domain SEO | every *N* days (OpenSEO default 30; daily for the free scores) | — | keywords, estimated traffic, backlinks, referring domains, authority |

**Sync now** buttons (global and per site) and the `sync_now` MCP tool bypass the cadence.

### Keeping a scale-to-zero database asleep

On Neon (or any Postgres that suspends when idle), every query wakes the compute for at least 5 minutes, and the free plan allows 100 CU-hours a month. Agents that poll the API would keep it awake all day, so repeated reads are served from the Next.js Data Cache:

| Read | Cached for | Dropped early by |
|---|---|---|
| API token and OAuth access-token checks | the current UTC hour (an access token still stops at its expiry) | revoking the token or grant |
| `get_overview` (REST and MCP), per range | the current UTC hour | every collection run, any tool or Settings action that writes |
| "an owner account exists" on the login page | the current UTC day ("no owner yet" is never cached) | creating the account |
| browser session | 5 minutes, in a signed cookie | signing out (in that browser only) |

What it changes: `lastUsedAt` on tokens is accurate to the hour, `generatedAt` in `get_overview` tells when the numbers were computed, and a session deleted directly in the database, or a copy of the session cookies taken before sign-out, stays usable for up to 5 minutes. Run a single scheduler: the Vercel cron **or** the GitHub workflow, not both.

### Integrations

| Provider | Credentials | Notes |
|---|---|---|
| Google Search Console | OAuth (recommended) or service account (JSON key in Settings, or `GSC_SERVICE_ACCOUNT_JSON` / `GSC_CLIENT_EMAIL` + `GSC_PRIVATE_KEY`; any key formatting is accepted) | OAuth sees every property on your account. With a service account, add its email as a user on each property. |
| PostHog | Personal API key (`project:read`, `query:read`) + US/EU host | Uses HogQL. If one project tracks several sites, set the site's `$host` filter. |
| Sentry | **User** auth token (`org:read`, `project:read`, `event:read`) + optional org slug | Without an org slug, the token's first organization is used. `https://de.sentry.io` for EU, or your self-hosted URL. |
| OpenSEO | API key (`oseo_…`) and an optional monthly USD cap | One domain overview and one backlink summary per site per period. 1,000 credits = $1. |
| Open PageRank | Free API key | 0–10 authority score. |
| Ahrefs (free) | Free APIv3 key | Domain Rating via `/v3/public/domain-rating-free` (no API units). Shown as **DR**, preferred over other authority scores. |

Credentials entered in Settings are stored **AES-256-GCM encrypted** (key derived from `ENCRYPTION_KEY` or `BETTER_AUTH_SECRET`). Every provider can also be configured through env vars (see `.env.example`); values from Settings take precedence.

## AI / MCP

Endpoint: `POST <your-url>/api/mcp`. This is the Streamable HTTP transport, stateless, returning JSON responses.

Clients that speak MCP OAuth (Claude, Cursor, Grok) only need the URL. A request without a token returns `401` with `WWW-Authenticate` pointing at the protected-resource metadata. The client registers itself, opens the consent page, and stores a refresh token.

```bash
claude mcp add --transport http accura-watch https://watch.example.com/api/mcp
```

Scripts and clients that cannot do OAuth still use a token from Settings → MCP & API:

```bash
claude mcp add --transport http accura-watch https://watch.example.com/api/mcp \
  --header "Authorization: Bearer aw_xxx"
```

For clients that cannot send headers, `…/api/mcp?key=aw_xxx` still works but is **deprecated**: the token ends up in URL logs. Responses to it carry a `Deprecation` header, and each use is logged (path and user agent, never the token). Prefer the `Authorization` header. OAuth access tokens are not accepted in the query string, and they only authorize `/api/mcp` (not the REST API).

**Tools**

| Tool | What it does |
|---|---|
| `get_overview` | All sites' KPIs with deltas, portfolio totals and alerts. Start here. |
| `get_site_report` | Everything about one site: series, top queries/pages, referrers, issues, SEO. |
| `get_alerts` | Downtime, expiring TLS, traffic drops, error spikes, failing syncs. |
| `list_sites` | Sites with their provider mappings and sync status. |
| `query_search_console` | **Live** Search Analytics query: any dimensions, filters, dates. |
| `run_hogql` | **Live** read-only HogQL query on the site's PostHog project. |
| `list_sentry_issues` | **Live** Sentry issue search. |
| `get_domain_seo` | **Live** authority/backlinks/keywords for *any* domain, competitors included. |
| `check_site_health` | **Live** HTTP + TLS check. |
| `add_site` / `update_site` / `remove_site` | Manage sites (mappings are auto-detected). |
| `import_sites_from_gsc` / `list_gsc_properties` | Import from Search Console. |
| `auto_match_projects` | Map PostHog/Sentry projects to sites by name. |
| `sync_now` | Collect fresh data now. |
| `get_integrations` | Provider connection status (never returns secrets). |

**Prompts**: `weekly_review`, `seo_deep_dive`, `incident_triage`.

**REST**: `GET /api/v1` lists the tools with their JSON schemas. `POST /api/v1/tools/<name>` with a JSON body calls one. Both use the same Bearer token or a browser session. `/llms.txt` describes the instance for LLMs.

## Project layout

```
src/lib/providers/   API clients: google (GSC + OAuth), posthog, sentry, seo (OpenSEO, OPR, Ahrefs), health
src/lib/collect/     collectors + scheduler (cadence, SyncState, backfill)
src/lib/metrics.ts   read model: overview, site report, alerts (shared by UI + MCP)
src/lib/sites.ts     site CRUD, GSC import, auto-matching
src/lib/mcp/         tool registry (zod → JSON Schema) + JSON-RPC MCP server
src/app/(app)/       dashboard, site detail, sites, settings
src/app/api/         auth, cron, mcp, v1 (REST), Google OAuth
```

## Contributing

PRs welcome. Run `npm run typecheck && npm run lint && npm run build` before opening one. To add a data source:

1. Write a provider in `src/lib/providers/`.
2. Add a collector in `src/lib/collect/collectors.ts`.
3. Surface it in `src/lib/metrics.ts`.
4. Expose any live queries as tools in `src/lib/mcp/tools.ts`.

See `AGENTS.md` for conventions (AI coding agents read it too).

## License

MIT
