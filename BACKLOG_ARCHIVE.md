# Backlog archive

Resolved issues. Newest first.

---

## BUG-019 · [providers] A content-policy `403` counts as an auth failure and can auto-disable a valid key

**Steps:** Run three calls on the same connection where the upstream returns `403` for a non-auth reason (e.g. OpenRouter's age-gated models `"requires you to complete ... 18+ age confirmation"`), then check `connections.is_active`.
**Expected:** Only a real authentication failure (`401`, or a `403` whose body indicates an invalid/revoked/expired/unauthorized key) should count toward the 3-strike auto-disable; a content-policy `403` on one model should not disable the whole key, and a `200` on an already-disabled key should not erase `auth_failures`.
**Actual:** `recordConnectionOutcome` treated every `403` as an auth failure, auto-disabling valid keys after 3 age-gated `403`s, and a concurrent `200` reset `auth_failures` to `0` while leaving `is_active=0`.
**Severity:** medium
**Fixed:** 2026-12-07 — `recordConnectionOutcome` (`providers/connections.ts`) now gates `403` via `isAuthFailureStatus(status, errorBody)` so only `401` or auth-error `403` bodies increment `authFailures`, and `2xx` only resets `authFailures` / `rateLimitedUntil` on active connections. `proxy.ts` passes upstream error text to `recordConnectionOutcome` and skips live circuit/connection mutation during probes (`probe: true`). Verified in `connections.spec.ts`.

---

## BUG-018 · [/keys] create-key form accepts token/request limits beyond the JavaScript safe-integer range

**Steps:** `/keys` → New key, enter `99999999999999999999` (20 digits) in "Monthly tokens", submit.
**Expected:** The limit is rejected or capped; values past `Number.MAX_SAFE_INTEGER` (9007199254740991) are not stored as a precise limit.
**Actual:** The key was created and the limit stored as the float `1e20` — beyond safe-integer precision, an effectively nonsense "unlimited" value — while the form reported success.
**Severity:** low
**Fixed:** 2026-09-11 — `parseLimits().num()` in `keys/+page.server.ts` now also requires `n <= Number.MAX_SAFE_INTEGER`, so an over-range monthly/daily token, dollar, RPM or TPM value is a `400` with a message naming the ceiling. Same guard added to `parseCacheTtl` (its `Number.isInteger` check passed `1e20`) and to `posInt()` in `v1/admin/keys/+server.ts` (an over-range admin-API limit now falls back to `null` = unlimited rather than storing a float). Verified against a built server: `?/create name=x monthlyTokens=99999999999999999999` → `400`, a sane value still `200`; admin API `daily_tokens: 1e20` stores `null`.

---

## BUG-017 · [/keys, /providers, /combos, /models] actions on a non-existent id return a success-shaped response

**Steps:** Log in, POST `/keys?/toggle` (or `?/delete`, `?/setAcl`, `?/setLimits`; `/providers?/toggleKey`, `?/disconnect`; `/combos?/delete`, `?/setStrategy`, `?/setMode`, `?/setTargetPurpose`, `?/setTargetWeight`, `?/move`, `?/removeTarget`; `/models?/resetPrice`) with an id that matches no row.
**Expected:** Reject the unknown id with a `400`/`404`, consistent with the sibling actions (`/providers?/connect`, `/budget?/setAllowance`, `/keys?/create`, `/combos?/addTarget`, `/models?/setPrice`) that already do.
**Actual:** `200` with a success-shaped payload even when nothing was matched, e.g. `/keys?/toggle id=non-existent` → `{"type":"success","data":"[{\"ok\":1},true]"}`. A no-op delete/disable reported as done is potentially security-relevant.
**Severity:** medium
**Fixed:** 2026-09-11 — the mutating service functions now report whether a row was matched: `setVirtualKeyDisabled` / `deleteVirtualKey` / `setVirtualKeyLimits` / `setVirtualKeyAcl` (`auth/virtual-keys.ts`), `setConnectionActive` / `removeConnection` (`providers/connections.ts`), `disconnectProvider` (`providers/service.ts`), and `deleteCombo` / `setComboStrategy` / `setComboMode` / `setComboTargetPurpose` / `setComboTargetWeight` / `removeComboTarget` / `moveComboTarget` (`combos/service.ts`) all return `boolean` (`clearModelPrice` already did). Each affected form action `fail(404, …)`s when the call returns false. The `?/keys/toggle` + `?/delete`, `?/providers/toggleKey` + `?/removeKey` + `?/disconnect`, `?/combos/delete` + `?/removeTarget` + `?/move`, and `?/models/resetPrice` client `use:enhance` handlers no longer toast a false success — they surface the failure via `resultError` like their siblings; the create-key dialog now shows the error instead of closing silently; the keys/combos delete confirms moved to `enhance`'s pre-submit `cancel()` so the row is not deleted before the prompt. New unit tests: `combos/service.spec.ts`, `providers/service.spec.ts`, plus cases in `virtual-keys.spec.ts`, `connections.spec.ts`, `price.spec.ts`. Verified every repro against a built server (all now `404`/`400`, happy paths still `200`); 350 unit tests green twice, e2e green, check/lint clean.

---

## BUG-016 · [providers] disconnect provider fails with FOREIGN KEY constraint failed

**Steps:** Connect a provider, make at least one proxied request through it (so `request_logs.connection_id` is set), then Providers page → Disconnect.
**Expected:** Provider and its keys/models are removed, log rows stay with nulled refs.
**Actual:** `[500] POST /providers` — `SqliteError: FOREIGN KEY constraint failed` at `disconnectProvider (providers/service.ts:102)`. Same for removing a single key with logs via `removeConnection`.
**Severity:** high
**Fixed:** 2026-09-04 — Migration 0034 rebuilds `request_logs` and `combo_targets` with `connection_id` FK changed from `ON DELETE NO ACTION` to `ON DELETE SET NULL` (migration 0009 added the columns with bare `ALTER TABLE ... REFERENCES` which defaulted to `NO ACTION`). `disconnectProvider` and `removeConnection` also null out refs in an explicit transaction before deleting. The disconnect/remove-key confirm dialogs are now daisyUI modals instead of browser `confirm()`. Verified: repro case passes, migration applies cleanly to existing + fresh DB, all 343 unit tests green twice, check/lint clean.

---

## BUG-015 · [tests] pricing spec fails on the second run because health spec leaks catalog_health

**Steps:** `pnpm test:unit -- --run` twice against the same `.vitest-server.db` (the WORKFLOW
isolation check), with `catalog/health.spec.ts` running before `catalog/pricing.spec.ts`.
**Expected:** Green both times.
**Actual:** Run 1 green; run 2 fails 6 assertions in `pricing.spec.ts`. `health.spec.ts`'s
"refresh health record" test calls `recordRefresh({ entries: 110 }, { accept: true })` and never
deletes the `catalog_health` settings row it writes. `pricing.spec.ts` only wiped `model_pricing`
and `model_catalog` in `beforeEach`, so its `refreshCatalog()` read the stale `lastGood.entries: 110`,
judged its 1-entry fixture a 99% collapse, rejected the write, and every lookup came back empty.
**Severity:** medium
**Fixed:** 2026-09-03 — `pricing.spec.ts` now also clears `catalog_health` in `beforeEach` /
`afterAll` (a shared `wipe()` helper), so it is hermetic regardless of run order, and
`health.spec.ts`'s DB-touching describe deletes the row in `afterAll` so it stops polluting
`seed.spec.ts` and the real `refreshProviderCatalog` path. Verified: server suite green three runs
in a row and `pnpm test:unit -- --run` green twice.

---

## BUG-014 · [chat] playground renders assistant replies as raw markdown

**Steps:** Open the chat playground, pick any model, ask for an answer that uses markdown
(a heading, a list, **bold**, a fenced code block).
**Expected:** The reply reads like a chat reply — headings, lists, emphasis and code
blocks laid out.
**Actual:** `chat/+page.svelte` put `msg.content` straight into a `whitespace-pre-wrap`
div, so heading hashes, emphasis asterisks and code-fence backticks all showed literally
and a long answer was a wall of punctuation.
**Severity:** low
**Fixed:** 2026-09-03 — assistant messages now go through a `Markdown.svelte` component
(marked + DOMPurify.sanitize) styled to the Swiss system: hairline-bordered `base-200`
code blocks, disc/decimal lists, red underlined links, bordered tables, no radius or
shadow. User messages stay verbatim, and the Copy button still copies the raw markdown.
Verified live against a real provider in both themes: headings, nested lists, ordered
lists, blockquote, inline + fenced code, links and a GFM table all render; the streaming
cursor, Stop, Regenerate and Clear still work.

---

## BUG-013 · [catalog] A provider whose base URL is an unresolved template is offered as connectable

**Steps:** Refresh the provider catalog and look for `neon` on the Providers page, then try to
connect it.

**Expected:** Only providers with a real endpoint are offered.

**Actual:** models.dev publishes `neon` with `api` set to the literal string
`${NEON_AI_GATEWAY_BASE_URL}/v1` — a template the consumer is expected to expand.
`refreshProviderCatalog` only checked that `api` was non-empty, so the placeholder was stored as a
base URL and shown as connectable. Connecting it sends a request to a nonsense host.

**Severity:** low

**Fixed:** 2026-09-03 — both `refreshProviderCatalog` and `scripts/snapshot-catalog.ts` now require
`api` to match `^https?://`. Found by the bundled-snapshot spec asserting every seeded row has a
usable base URL, which is the kind of thing that check exists for; the seed dropped from 186 to 185
rows accordingly.

---

## CHORE-001 · [crypto] `last4()` is dead code

`src/lib/server/crypto.ts` exports `last4()`, which pads short secrets with `•`. Nothing imports it:
`connectProvider` and `createVirtualKey` both inline `.slice(-4)` instead, so a secret shorter than
four characters is stored unpadded and the helper's only reason to exist is unused. Either route both
call sites through it or delete it.

**Severity:** low

**Fixed:** 2026-09-03 — `connectProvider` and `createVirtualKey` both call `last4()` instead of
inlining `.slice(-4)`, so a secret shorter than four characters is padded rather than stored short,
and the helper is no longer dead.

---

## CHORE-002 · [db] Cost columns are declared `integer` but hold fractional dollars

`models.input_cost` / `output_cost` and the new `model_pricing.input_cost` / `output_cost` are
declared `integer(...)` while every value written is dollars per million tokens and routinely
fractional (`0.59`, `2.4`). SQLite's INTEGER affinity stores these as REAL rather than truncating,
so nothing is lost today and Drizzle reads them back correctly — but the declaration says the
opposite of what the column holds, and any future code that trusts the type (a rounding helper, a
migration to a stricter engine) will silently lose precision. Move both tables to `real(...)` in one
change so the two stay consistent.

**Severity:** low

**Fixed:** 2026-09-03 — `models.input_cost` / `output_cost` and `model_pricing.input_cost` /
`output_cost` are declared `real(...)`, matching the fractional dollars-per-million they actually
hold. Migration 0005 is SQLite's table-rebuild form; verified on a populated database that every row
survives and `0.59` / `0.79` read back unchanged, with both columns reporting type REAL afterwards.

---

## CHORE-003 · [providers] `gemini` slug does not match models.dev's `google`

25 of the 28 curated providers now use the same slug as their models.dev provider id, so
`lookupPricing` finds their prices exactly. Three do not. `sambanova` and `hyperbolic` are simply
absent from models.dev, so there is nothing to match and a cross-provider estimate is the honest
result. `gemini` is different: models.dev calls it `google` and publishes 39 priced models, all of
which currently resolve as `estimated` instead of exact.

Renaming the slug would fix that, but `gemini` is the shipped model-addressing prefix — every
`gemini/...` string in a user's agent config and every virtual key scoped to `gemini` would break.
Either accept estimated pricing for Gemini, or rename with an alias that keeps `gemini/...`
resolving (ROADMAP 7.3 model aliases would make this cheap). Maintainer's call.

**Severity:** low

**Fixed:** 2026-09-03 — with a correction to the premise. `ProviderDef` gained an optional
`pricingSlug` and `lookupPricing` now takes a chain of slugs, trying each before falling back to the
cross-provider median, so a provider whose gateway slug differs from its catalog id can still resolve
exact prices without renaming the shipped model-addressing prefix.

The original entry claimed Gemini resolved as `estimated`. That was wrong: it only checked models.dev,
and litellm publishes those rows under `litellm_provider: "gemini"`, which already matched. Making
`pricingSlug` a _fallback_ rather than a replacement matters for exactly that reason — pointing gemini
straight at `google` would have discarded a working litellm row had models.dev ever dropped its entry.
Live: `["gemini", "google"]` resolves exact, and `sambanova`, which genuinely has no rows anywhere,
correctly reports `estimated: true` instead of pretending.

---

## BUG-011 · [auth] Setting or changing the admin password requires no current password

**Steps:** With the dashboard open (auth disabled, the documented default, or an already-authenticated
session), go to Settings and submit a new password.

**Expected:** Changing an existing password re-authenticates first. Standard practice, and it is what
stops a walked-up-to or left-open session from taking the box over.

**Actual:** `settings/+page.server.ts` `setPassword` checks only `passwordIsManaged()` and the
8-character minimum, then calls `setAdminPassword` unconditionally. With auth disabled every visitor
is `{ id: 'admin' }` (`hooks.server.ts`), so anyone who can reach the dashboard can set a password and
lock the owner out; with auth enabled, any live session can silently change it. The first-run case
(no password set yet) is legitimately open — the gap is that an _existing_ password is replaced
without proving knowledge of it.

**Severity:** low

**Fixed:** 2026-09-03 — `setPassword` now requires the current password whenever one is already set,
and `disableAuth` requires it unconditionally. Both forms grew a `currentPassword` field, shown only
when a password exists, with the right `autocomplete` hints. First-run is deliberately unchanged: with
no password set there is nothing to prove, so the field is absent and setting one still works in a
single step.

Verified as the full cycle WORKFLOW asks for: set a password with no current field present, reload
and stay authenticated, reject a change with the wrong current password, accept it with the right
one, log out to the gate, reject a wrong login, accept the right one with the `next` redirect
honoured, reject a disable with the wrong current password, accept it with the right one, and
confirm the dashboard opens without a cookie afterwards.

---

## BUG-010 · [models] Models page loads every model row on every visit

**Steps:** Connect two or three providers with large rosters, set import scope to `free`, then open
the Models page and inspect the payload.

**Expected:** The page is bounded — paginated, or at least limited to tracked models — the way the
Logs page is (`PAGE_SIZE = 100`).

**Actual:** `models/+page.server.ts` calls
`listModels({ includeMissing: true, includeExcluded: true })` with no limit and serialises the
whole result to the client. `includeExcluded: true` deliberately defeats the import scope, which is
the one mechanism that would otherwise bound it, so a gateway with a few large providers ships
thousands of rows on every page load and every form-action re-render.

**Severity:** medium

**Fixed:** 2026-09-03 — `listModels` now builds its conditions in SQL instead of selecting every row
and filtering in JavaScript, and takes an optional `limit`. Every caller benefits, `/v1/models` and
the bulk prober included, since none of them were ever loading only what they needed either.

The Models page stopped asking for `includeExcluded: true` unconditionally. Provider and "show
untracked" now drive the URL, so the server decides what to send rather than the client hiding rows
it already downloaded; search, health, free-only and sorting stay client-side over the bounded set.
A `ROW_LIMIT` of 1000 caps the payload with a visible notice when it bites, and the header counts
come from a new `countModels()` aggregate so they stay truthful regardless of what was loaded.

Measured against a real 424-model OpenRouter roster with a `free` import scope: the default view
went from 424 rows to 19. Browser-verified that toggling untracked changes what the server sends
(not merely what is displayed), that the provider select scopes the rows, and that the header
reports database counts rather than page length.

---

## BUG-009 · [keys] Key provider restriction lists only the six curated providers

**Steps:** Connect a provider that comes from the models.dev catalog rather than the curated
registry (the Providers page offers ~180 of them). Go to API Keys → New key and try to scope the
key to that provider.

**Expected:** The restriction list offers every provider actually connected to this gateway.

**Actual:** `keys/+page.server.ts` returns `providerSlugs: PROVIDER_SLUGS`, which is
`Object.keys(PROVIDERS)` — the six curated slugs only — and `keys/+page.svelte:134` renders the
checkbox list straight from it. A connected catalog provider can never be selected, and because
`resolveTarget` enforces `allowedProviders.includes(slug)`, any key that is scoped at all
implicitly 403s every catalog provider. The list should come from `listProviders()`.

**Severity:** medium

**Fixed:** 2026-09-03 — the Keys page load now returns `listProviders()` (what is actually connected)
instead of the `PROVIDER_SLUGS` constant, and renders each provider by display name rather than
slug. A catalog provider can now be scoped, and a key scoped at all no longer implicitly 403s every
provider outside the curated registry.

With nothing connected the picker shows an explanatory empty state instead of a wall of checkboxes
for providers the user has no key for — which is also the clean proof of the fix, since the old code
listed all 28 curated providers there. Also folded in the duplicate `listModels()` call in the same
load function.

Verified in the browser (zero provider checkboxes and no Anthropic/OpenAI/Groq labels on a fresh
database, key creation still works, both themes clean) and live against OpenRouter: the connected
provider is the only one offered, a key scoped to it returns 200, and a key scoped elsewhere returns 403.

---

## BUG-006 · [gateway] Unknown vendor body fields are forwarded to upstream providers

**Steps:** Send a chat completion carrying a vendor-prefixed top-level field alongside the
standard ones — DeepSeek Harness sends `dsh_session_log` and `dsh_plugin_packages` on every
request when enabled. Inspect what reaches the provider.

**Expected:** The gateway does not silently relay a client's private payload to an arbitrary
third-party provider. README promises a local-first posture; an unrecognised field should be
stripped (or at minimum surfaced) rather than forwarded by default.

**Actual:** The same `{ ...opts.body }` spread at `src/lib/server/gateway/proxy.ts:29` forwards
every unknown top-level field verbatim. Per DeepSeek's own wire-extension reference,
`dsh_session_log` can carry the session working directory, system-prompt snapshots, user and
assistant content, raw assistant chunks, tool arguments and tool results — and that document
states explicitly that "a gateway selected through `baseURL` receives the same values as the
official endpoint". A user routing through a free provider leaks all of it with no warning.

**Severity:** high

**Fixed:** 2026-09-03 — `filterBodyFields` in `src/lib/server/gateway/compat.ts` now runs after
`applyCompat` in the proxy. Top-level fields outside a known set are removed before the request
leaves the machine, so `dsh_session_log` — working directory, system-prompt snapshots, user and
assistant content, tool arguments and results — no longer reaches an arbitrary provider by default.

The allowlist is deliberately generous, because being wrong here would silently break working
requests: the full OpenAI chat-completions surface plus the sampler extensions most
OpenAI-compatible servers accept (`top_k`, `min_p`, `repetition_penalty`, `reasoning`,
`guided_json`, …). Genuinely vendor-specific parameters are declared per provider through
`CompatProfile.passthroughFields`; OpenRouter keeps `provider`, `transforms`, `route`, `models`,
`plugins` and `usage`.

The important property is that it fails visibly rather than silently. Every unrecognised field is
recorded on `request_logs.stripped_fields` (migration 0004) under **both** policies, shown on the
Logs page as a per-row marker and named in the expanded detail, so a parameter this gateway does not
know yet is discoverable instead of mysteriously ineffective. Settings gains an "Outbound request
body" control to switch to `pass` when a user needs one through immediately; the default is `strip`.

Verified live against OpenRouter with a real `dsh_session_log` payload: the default run returned 200
with the field removed and both `dsh_*` names logged, and after switching to `pass` the same request
returned 200 with the field forwarded and still logged. Covered by 7 further cases in
`src/lib/server/gateway/compat.spec.ts`.

---

## BUG-005 · [gateway] Request body is forwarded with zero normalisation

**Steps:** Point an OpenAI-SDK client that targets reasoning models at the gateway (DeepSeek
Harness `llm-pi-ai` reproduces both cases out of the box) and send a chat completion to a
provider whose upstream is not OpenAI itself, e.g. `groq/…` or `cerebras/…`:

- a system prompt sent as `role: "developer"`
- an output cap sent as `max_completion_tokens` instead of `max_tokens`

**Expected:** The gateway is the thing that reconciles client dialect with upstream dialect —
that is what "one endpoint, every provider" means. The request should reach the provider in the
shape that provider accepts.

**Actual:** `forwardChatCompletion` builds the upstream body as
`{ ...opts.body, model: target.modelId }` (`src/lib/server/gateway/proxy.ts:29`), so the client's
exact wire shape is passed through untouched. The provider rejects it. The same request succeeds
against `openrouter/…` and fails against `groq/…`, which is precisely the incompatibility the
gateway exists to hide.

**Severity:** high

**Fixed:** 2026-09-03 — `src/lib/server/gateway/compat.ts` gives every provider a `CompatProfile`
(`developerRole`, `maxTokensField`, `streamOptions`), resolved on `ProviderDef` and applied by
`forwardChatCompletion` through `applyCompat` instead of forwarding the caller's body verbatim.

The defaults are the lowest common denominator, because that is the shape the registry's
OpenAI-compatible providers actually accept: `role: "developer"` is rewritten to `system` and
`max_completion_tokens` is renamed to `max_tokens`. Rewriting down is always safe — `system` is
universal, and only OpenAI itself requires the newer fields, so `openai` is the one provider
declaring `passthrough`. A provider needing the opposite can ask for `max_completion_tokens`.
`applyCompat` also took over the `stream_options` injection that was inline in the proxy, so a
provider that rejects it can opt out.

`applyCompat` copies the body rather than mutating it, which matters because `probe.ts` and the
chat playground share the object. Verified live against OpenRouter with the exact request shape
DeepSeek Harness sends (`developer` role + `max_completion_tokens`): both transforms fired, the
non-streaming call returned 200, and the streaming call returned 200 with `[DONE]` and usage
intact. Covered by `src/lib/server/gateway/compat.spec.ts` (13 cases).

Field _filtering_ — stripping unrecognised vendor payloads such as `dsh_session_log` — is BUG-006
and lands in the same function; the seam is deliberately left open for it.

---

## BUG-012 · [catalog] Every major lab is filtered out of the connectable provider list

**Steps:** Open the Providers page and look for Anthropic, OpenAI, xAI, Together, DeepInfra,
Perplexity, Cohere or Venice. Then run
`sqlite3 data/gateway.db "select count(*) from provider_catalog"`.

**Expected:** The catalog carries the providers a user would actually reach for first.

**Actual:** 186 rows, and not one of them is a major lab. `refreshProviderCatalog`
(`src/lib/server/catalog/providers.ts`) keeps only entries matching `Boolean(p.id && p.api)`.
models.dev publishes 212 providers, of which 186 have `api` and **26 do not — and those 26 are
precisely the ones that matter**: anthropic, openai, google, google-vertex, xai, mistral,
cerebras, groq, cohere, perplexity, togetherai, deepinfra, venice, amazon-bedrock, azure,
watsonx, vercel and the rest.

The cause is a wrong assumption about the feed. models.dev sets `api` only for providers it
describes by a bare OpenAI-compatible base URL; a provider integrated through a native AI-SDK
package carries `npm` instead (anthropic → `@ai-sdk/anthropic`, openai → `@ai-sdk/openai`). The
filter therefore selects _against_ every well-known vendor and leaves a Providers page listing
Zenifra, Vancine, OrcaRouter, Meganova and HPC-AI while OpenAI and Anthropic are absent. Only the
six curated entries in `PROVIDERS` keep groq / cerebras / mistral / gemini reachable at all.

`https://models.dev/catalog.json` does not fix this — its `providers` section is the same 212
entries with the same shape, and the anthropic entry there also has no `api`.

Model metadata is unaffected: `fromModelsDev` walks every provider's embedded `models` map
regardless of `api`, so Claude's context and pricing are already in `model_catalog`. It is the
_provider_ that is unconnectable, not the model data.

**Fix:** stop letting the presence of `api` decide connectability. Carry a base-URL fallback for
the vendors that are OpenAI-compatible but described by `npm`, and leave out only the ones that
genuinely cannot take a pasted API key (bedrock, azure, vertex, watsonx, sap-ai-core — SigV4 /
ADC / api-version auth).

**Severity:** high

**Fixed:** 2026-09-03 — connectability is no longer decided by models.dev. The curated registry
moved to `src/lib/server/providers/defs.ts` (a dependency-free module) and grew from 6 to 28
providers, every base URL verified by probe rather than from memory; OpenAI, Anthropic, xAI,
DeepSeek, Together, Cohere, DeepInfra, Fireworks, Moonshot, Venice, Nebius, NVIDIA, Alibaba, Z.ai
and the rest are connectable again. models.dev keeps the ~186-entry long tail, where its `api`
filter is correct, so a feed change can now only move the tail and never the majors.

`scripts/verify-providers.ts` (`pnpm verify:providers`) probes every curated base URL and exits
non-zero on an unreachable one, so the list stays correct rather than being correct once. It
probes with a deliberately rejected key because several providers answer 404 to a fully anonymous
request — that detail was found by the script itself producing a false positive on `gemini`.

Slugs were also aligned to models.dev provider ids (`together` -> `togetherai`, `fireworks` ->
`fireworks-ai`, `moonshot` -> `moonshotai`, `novita` -> `novita-ai`, `dashscope` -> `alibaba`,
`inference-net` -> `inference`). That removes duplicate rows on the Providers page and, because
`lookupPricing` keys on the provider slug, makes 25 of 28 curated providers resolve exact prices
instead of a cross-provider estimate. See CHORE-003 for the three that still do not.

---

## BUG-008 · [catalog] Canonical-key collapse discards provider-specific pricing

**Steps:** Refresh the catalog, then compare `model_catalog` costs against what models.dev actually
publishes for the same model at different providers.

**Expected:** Cost is a property of `(provider, model)`, not of a model name. Two providers serving
the same open-weight model charge different rates, and the catalog must not pretend otherwise.

**Actual:** `normaliseName` strips the vendor prefix and any `:free` / `@latest` suffix, so every
provider's copy of a model collapses onto one catalog key, and each source writes with
`out.set(key, …)` — last write wins, ordered by however the upstream JSON happens to be keyed. The
stored cost is therefore effectively arbitrary among that model's providers.

Measured against the live feeds:

- **491 of 1939** canonical models in models.dev (25%) carry more than one distinct input price
- `deepseek-v4-pro` ranges `$0.435` … `$1.74` — a 4x spread — and resolves to whichever provider
  models.dev listed last
- several providers publish `$0` for models others charge for (`alibaba-token-plan`), so `isFree`
  flips on the same mechanism
- collisions lost to the collapse: models.dev 7490 -> 2134, litellm 3517 -> 2611, openrouter
  425 -> 346; of those, 12 openrouter keys collapse a `:free` (and sometimes `:batch`) variant onto
  its paid sibling

This is load-bearing for Phase 6: 6.1 per-request cost, 6.2 price editor base rates and 6.4 budget
caps would all enforce against a price picked at random for a quarter of the catalog.

**Fix:** split the catalog in two. Canonical, provider-independent facts (context, modalities,
capabilities, family) stay keyed by normalised name — that collapse is the enrichment mechanism and
is correct. Cost and `isFree` move to a `(provider, model)` key and are never merged across
providers.

**Severity:** high

**Fixed:** 2026-09-03 — split `model_catalog` into canonical, provider-independent
facts and a new `model_pricing` table keyed `(provider_slug, model_key)`. Each source now emits
per-provider price rows; `lookupPricing(slug, modelId)` returns the exact row, or a cross-provider
median flagged `estimated` (surfaced on `models.cost_estimated`). Against the live feeds this is
10,599 price rows across 312 providers where the old code kept one arbitrary price per name, with
680 canonical models that genuinely carry more than one price now resolved correctly and 720 free
rows preserved instead of being overwritten by a paid sibling. Covered by
`src/lib/server/catalog/pricing.spec.ts`.

---

## BUG-007 · [catalog] Merged capability objects are taken whole, so `vision` is always lost

**Steps:** Run a catalog refresh, then inspect `capabilities` on any model that models.dev knows
about (most of them). Compare against litellm's `supports_vision` for the same model.

**Expected:** The three sources are complementary, so a model should end up with the union of what
they know — models.dev contributes `reasoning` / `toolCall` / `attachment`, litellm contributes
`toolCall` / `vision`. Nothing else populates `vision`.

**Actual:** `refreshCatalog` merges in the fixed order models.dev → litellm → openrouter, and
`mergeInto` takes the **whole object** with `prev?.capabilities ?? entry.capabilities`
(`src/lib/server/catalog/merge.ts`), not field by field. models.dev is merged first and never
sets `vision`, so for every model it covers, litellm's `vision` flag is discarded and
`capabilities.vision` stays `undefined` forever. `modalities` has the same whole-object problem.
`enrichAllModels` then compounds it — `capabilities: m.capabilities ?? catalog.capabilities`
means an already-written partial object is never corrected by a better catalog. ROADMAP 4.5.1
("show `vision` badge — already have `reasoning` / `toolCall`") is this bug's symptom, recorded
as a missing feature.

**Severity:** medium

**Fixed:** 2026-09-03 — `mergePartial` merges field by field and unions capability
flags and modalities, and it is now applied _within_ each source too, not just across them: the
same model listed under many models.dev providers no longer lets the last one overwrite the
capability flags of the others. `enrichAllModels` now prefers the catalog over an already-written
partial value so a stale row is corrected on the next sync. Against the live feeds 787 canonical
entries now carry `vision`, which the whole-object merge had always discarded.

---

## BUG-004 · [tests] integration spec writes to the real dev database

**Steps:** Run `pnpm test:unit` twice, or run it after connecting a provider called
`groq` in dev.
**Expected:** `gateway.integration.spec.ts` runs against a throwaway database and leaves
no trace.
**Actual:** The spec set `process.env.DATABASE_PATH` at module load, but SvelteKit's
`$env/dynamic/private` (which `env.ts` reads) is resolved from `.env*` files + the
process env captured at plugin init, so the assignment was ignored and every run hit
`./data/gateway.db`. Its `afterAll` only removed an unused temp dir, so the fixture rows
(`Fake` provider, `groq/tiny-1` model) stayed in the dev DB and the next run failed with
`UNIQUE constraint failed: providers.slug` / `502` / `expected 'application/json' to
contain 'text/event-stream'`.
**Severity:** medium
**Fixed:** 2026-09-02 — added `.env.test` (`DATABASE_PATH=./data/.vitest-server.db` + a
fixed test encryption key), which `$env/dynamic/private` picks up under Vitest's `test`
mode. The spec now guards that it is pointed at a `.vitest` DB, wipes tables in
`beforeAll`, and deletes the DB files in `afterAll`. Verified: `pnpm test:unit` is green
and idempotent across repeated runs.

## BUG-003 · [auth] logout button never logs the user out

**Steps:** Sign in, then click the logout icon in the header.
**Expected:** Session is destroyed and you land on the login page.
**Actual:** `POST /login?/logout` returned 200 but the redirect went to `/`, the
`gw_session` cookie was never cleared, and protected routes stayed accessible. Root
cause: `hooks.server.ts` redirected _every_ request to `/login` (GET **and** POST) to
`/` while a session was valid, so the `logout` action never executed.
**Severity:** high
**Fixed:** 2026-09-02 — the `/login` → `/` redirect for logged-in users is now
restricted to `GET` requests, so the `logout` POST action runs.

## BUG-002 · [auth] enabling a password from Settings instantly logs you out

**Steps:** With no dashboard password set, open Settings and set one.
**Expected:** Password is saved and you stay signed in.
**Actual:** The `invalidateAll` after the action re-ran the `handle` hook, which now saw
`authEnabled() === true` with no session cookie (the open-access admin never had one) and
bounced the browser to `/login?next=/settings`.
**Severity:** medium
**Fixed:** 2026-09-02 — `setPassword` now calls `createSession(cookies)` when the current
request has no valid session, so the admin stays logged in after enabling auth.

## BUG-001 · [auth] login POST returns 500 whenever a dashboard password is set

**Steps:** Set a dashboard password (Settings → Set password, or `ADMIN_PASSWORD`), sign
out, then submit the login form.
**Expected:** Password is checked; on success a session is created and the user is
redirected to the dashboard.
**Actual:** `POST /login` responds 500. Server log: _"When using named actions, the
default action cannot be used."_ `src/routes/login/+page.server.ts` declared both a
`default` action (the login form) and a `logout` named action, which SvelteKit forbids.
The dashboard was completely unreachable once a password was set.
**Severity:** high
**Fixed:** 2026-09-02 — renamed the `default` login action to a named `login` action and
pointed the login form at `?/login` (with `next` preserved via a hidden field); `logout`
stays a named action. Both actions are now named, which is valid.
