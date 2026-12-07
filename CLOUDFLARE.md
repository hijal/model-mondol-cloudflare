# model-mondol on Cloudflare

This folder is a Cloudflare Workers port of model-mondol. The whole app runs inside one
SQLite-backed Durable Object.

```
request ─► Worker (_worker.js) ─► Durable Object "gateway"
             │ static files            ├─ SvelteKit server (dashboard + /v1/*)
             ▼                         ├─ SQLite (drizzle durable-sqlite, sync API)
           Assets                      ├─ in-memory routing state (RR, rate limits)
                                       └─ Alarm → scheduled model discovery + log pruning
```

## Commands

```sh
pnpm install
cp .env.example .env  # optional
pnpm dev              # vite dev on http://localhost:5173 (hot reload)
pnpm preview          # build + wrangler dev on http://localhost:8787
pnpm deploy           # build + wrangler deploy
pnpm test:unit -- --run
```

## Local development

`pnpm dev` runs SvelteKit in Node, outside any Durable Object. In dev mode only, the hook
binds a local better-sqlite3 file instead: `DATABASE_PATH` from `.env`, or `./data/dev.db`
when it is unset. Alarms are emulated with `setTimeout`, so the scheduled sync still runs.
Secrets and vars come from `.env`. The dev platform proxy reads `wrangler.dev.jsonc`, which
declares no Durable Object binding. This code is excluded from the production build.

`pnpm preview` runs the real Worker and Durable Object under `wrangler dev`. Use it to check
behaviour that depends on Cloudflare. Its state lives in `.wrangler/`, separate from the dev
database. Put secrets for it in `.dev.vars`.

## Secrets (set once)

```sh
openssl rand -base64 32 | npx wrangler secret put GATEWAY_ENCRYPTION_KEY
npx wrangler secret put ADMIN_PASSWORD
```

If `GATEWAY_ENCRYPTION_KEY` is not set, a key is generated and stored inside the Durable
Object. That works, but setting the secret is better for production. Keep the key the same
from then on, or the stored provider keys can no longer be decrypted.

Plain settings live in `vars` in `wrangler.jsonc`: `SYNC_CRON`, `SYNC_ON_START`, `ORIGIN`,
`CORS_ORIGINS`, `LOG_FORMAT` and `REQUEST_TIMEOUT_MS`. Set `ORIGIN` to the deployed
`https://…` URL so session cookies get the `Secure` flag.

## Differences from the Node version

- **Storage:** Durable Object SQLite instead of `better-sqlite3`. The Node `gateway.db`
  cannot be copied over.
- **Backup / restore:** the export is a JSON file, not a `.db` file.
- **Cron:** uses a Durable Object Alarm instead of `node-cron`. Times are evaluated in UTC.
- **Startup sync:** runs only when the last sync is more than 24 hours old, because Durable
  Objects cold-start often.
- **Bound parameters:** Durable Object SQLite allows at most 100 per statement. The client in
  `src/lib/server/db/client.ts` splits large multi-row `INSERT`s into chunks automatically.
- **Plan:** runs comfortably on the Workers Free plan (**100,000 Durable Object SQLite rows
  written per day**, reset at 00:00 UTC).
  - Sync only discovers models from your connected providers and writes only rows that changed
    — no external multi-source catalog bloat.
  - The default `SYNC_CRON` is daily (`0 3 * * *`).
