# model-mondol

Self-hosted, balanced-minimal multi-AI gateway aggregator for Cloudflare Workers. Connect
multiple OpenAI-compatible LLM providers in one place, discover and health-check their
models, and expose a single OpenAI/Anthropic-compatible API behind virtual gateway keys.

## What it does

- **Provider connect & key rotation** — paste an API key, it is validated then stored
  AES-256-GCM encrypted. Add multiple keys per provider for N× quota — the gateway rotates
  them, cools down a key on `429`, and disables one that keeps failing auth.
- **Unified API** — every provider behind `POST /v1/chat/completions`, `POST /v1/messages`
  (Anthropic-native), `POST /v1/messages/count_tokens`, `GET /v1/models`, and
  `GET /v1/models/<id>`. Models are addressed as `<provider>/<model>`, e.g.
  `openrouter/openai/gpt-4.1-nano`. Per-provider compatibility profiles reconcile request
  dialects (`developer` → `system`, `max_completion_tokens` ⇄ `max_tokens`, default
  `tool_choice`, `stream_options`).
- **Virtual keys** — hand out `gw-sk-...` keys to your agents while keeping real provider
  keys hidden. Optionally restrict a key to specific providers, models, or combos, apply
  per-minute RPM/TPM rate limits, or set an expiry date.
- **Combos** — named fallback chains addressed as `combo/<name>` with _priority_ or
  _round-robin_ strategy. Skips dead, locked, rate-limited, or open-circuit targets and
  fails over on `429` / `5xx` / network errors (up to 3 attempts).
- **Resilience** — circuit breaker (60s cooldown then probe), `429` key cooldown, `404`
  model lockout, and 1 transient retry on direct non-streaming requests.
- **Auto discovery + health** — models are pulled directly from each connected provider on
  connect and on a cron schedule (Durable Object Alarm). Track all models, free only, or a
  hand-picked selection. Health badges (🟢 alive / 🟡 rate-limited / 🔴 dead / ⚪ untested)
  update passively on real traffic or via single/bulk probes on the Models page.
- **Model aliases** — map short names (`fast` → `openrouter/openai/gpt-4.1-nano` or
  `smart` → `combo/default`) in Settings.
- **Streaming chat playground** — built-in SSE chat UI with markdown rendering, system
  prompt, TTFT/latency/token readouts, and stop/regenerate controls.
- **Request logs & JSON backup** — latency, TTFT, status, token counts, request IDs, and
  session grouping (`X-Session-Id`), plus full JSON database export/import in Settings.

Three providers ship as presets (Cohere, Agnes AI, OpenRouter). Any other OpenAI-compatible
API can be added from the Providers page → **Custom provider**.

See [CLOUDFLARE.md](CLOUDFLARE.md) for deployment instructions and
[docs/external-apis.md](docs/external-apis.md) for outbound HTTP details.

## Configuration

| var                      | why                                                                                                        |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `GATEWAY_ENCRYPTION_KEY` | base64 32-byte key (`openssl rand -base64 32`). Keep it stable so stored provider keys remain decryptable. |
| `ADMIN_PASSWORD`         | lock the dashboard behind a password. Unset = open (or set a managed password in Settings).                |
| `ORIGIN`                 | your deployed URL, e.g. `https://gw.example.com`, so session cookies get the `Secure` flag.                |
| `SYNC_CRON`              | model discovery + log pruning schedule (UTC). Default daily (`0 3 * * *`) in `wrangler.jsonc`.             |
| `LOG_FORMAT`             | `json` prints one JSON line to stdout per `/v1` request. Default off.                                      |
| `REQUEST_TIMEOUT_MS`     | abort an upstream call with no response headers after N ms (`0` = off).                                    |
| `CORS_ORIGINS`           | comma list of browser origins (or `*`) allowed to call `/v1`. Unset = off.                                 |

## Development

```sh
pnpm dev            # dev server (local better-sqlite3)
pnpm preview        # build + wrangler dev
pnpm deploy         # build + wrangler deploy
pnpm check          # svelte-check
pnpm lint           # prettier + eslint
pnpm test:unit      # vitest
pnpm test:e2e       # playwright
```

Stack: SvelteKit (`@sveltejs/adapter-cloudflare`) · Cloudflare Durable Object SQLite ·
Svelte 5 · Tailwind v4 + daisyUI · Drizzle ORM · marked + DOMPurify.
