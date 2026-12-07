# Roadmap

> **Note (2026-12-07, Cloudflare minimal build):** this fork removed several shipped features
> listed below: chaos injection, `/metrics` + Grafana board, the admin key API, the audit log,
> accent colour, the semantic cache, `/v1/route/preview`, onboarding, pipeline/fusion combos,
> `auto/*`, `pool/<model>`, context summarisation, all combo strategies except priority and
> round-robin, purpose/tag routing, the audio/image/moderation/rerank/legacy-completions
> endpoints, the test bench and alert webhooks. `ROADMAP_ARCHIVE.md` was deleted; the
> pre-removal tree is in `../model-mondol-cloudflare.backup-2026-12-07.tar.gz`. Proposals below
> that build on removed modules need re-scoping before they are picked up.

**Status: next-stage proposals added (2026-09-11).** Phases 1–15 are shipped.
Phases 16–21 below are proposed, unimplemented work, ordered by value and dependencies.
This planning update reopens the feature roadmap while retaining the lean, self-hosted
gateway scope. It does not mark any new feature as shipped.

The detailed record of every shipped phase — what landed, which module owns it, which
migration it needed — lives in `ROADMAP_ARCHIVE.md`. That file is the feature reference:
the source carries no comments, so those `Landed.` notes are the prose that explains the
internals. Implementation still follows [WORKFLOW.md](WORKFLOW.md).

## Shipped

| Phase | Theme                                                                                                                             | Archive                          |
| ----- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| 1–4   | SvelteKit gateway · Swiss design system · model import scope · provider favorites                                                 | —                                |
| 4.5   | Observability polish                                                                                                              | `ROADMAP_ARCHIVE.md` § Phase 4.5 |
| 5     | Health-aware routing engine (combos, failover, resilience, tags, purpose)                                                         | § Phase 5                        |
| 6     | Cost & quota (per-request cost, caps, RPM/TPM, free-tier, cache)                                                                  | § Phase 6                        |
| 7     | Governance & endpoints (ACL, `/v1/messages`, aliases, compat, `/v1/embeddings`)                                                   | § Phase 7                        |
| 8     | Ops (backup, cooldowns, alerts, `/metrics`, audit log, redaction)                                                                 | § Phase 8                        |
| 9     | Cache-affinity routing · `/v1/responses`                                                                                          | § Phase 9                        |
| 10    | `pipeline` / `fusion` combos · `auto/*` · summarisation · mid-stream bridge · replay · accent colour                              | § Phase 10                       |
| 11    | Semantic cache · batch test-bench · key provisioning API                                                                          | § Phase 11                       |
| 12    | Packaging (`npx` launcher, tool-output saver, key expiry, request id, timeouts, per-provider cap)                                 | § Phase 12                       |
| 13    | Endpoint surface (audio, image, moderation, rerank) · real tokenizer · health sweep · daily caps · `pool/<model>` · spend ceiling | § Phase 13                       |
| 14    | Resilience & client ergonomics (direct retry, clean shutdown, CORS, cost header, budget warnings)                                 | § Phase 14                       |
| 15    | Loose ends (passthrough retry, streaming cost trailer, error-source header, Grafana board, per-model defaults)                    | § Phase 15                       |

Already shipped and often re-requested — do **not** re-plan these:

- **Quick ping test** — Models page, per-row ▶ button → `probeModel()` (`max_tokens:1`, "ping")
- **Bulk test runner** — "Test untested / free / all" → concurrent probes with a 🟢/🟡/🔴 summary
- **Free-model filter** — "Free only" checkbox + the whole import-scope feature
- **Latency column** — sortable, per model (leaderboard-style comparison already possible)

## Known-incomplete edges (in scope, not yet built)

Named where they were deferred, not bugs — see `BACKLOG.md` for defects.

- **Audio / image cost** — no pricing feed, so `/v1/audio/*` and `/v1/images/*` log `cost: null`.
- **Passthrough failover** — retry covers only JSON non-stream passthrough (`/v1/embeddings`,
  `/v1/completions`, `/v1/moderations`, `/v1/rerank`). Multipart (audio transcribe/translate,
  image edits), binary (audio speech) and streaming passthrough stay single-shot.
- **Streaming limits** — a stream is never cached (exact or semantic) and carries cost as an
  SSE comment, not the `X-Gateway-Cost` header.
- **Combo shapes** — combo / `auto` / `pool` routing is chat-only; embeddings, audio and image
  are direct `<provider>/<model>` only.
- **Streaming TTS** — raw byte pass-through only.
- **Curated provider roster** — text/chat providers are curated; audio / image are not.

## Next-stage direction

Make model-mondol the gateway that helps an individual developer **choose a model for
their actual tasks, understand every routing decision, and control the resulting cost**.
The strongest opportunity is improving those daily decisions on top of the existing
gateway, rather than expanding the provider count as the main product goal.

### Repository assessment

This is a source review of the README, shipped-phase archive, schema, routing, gateway,
cost/quota, analytics, onboarding, backup, bench and test configuration. No live-provider
benchmark, runtime audit or test-suite run was performed for this planning update.
`BACKLOG.md` currently records no open issues; the opportunities below are proposals,
not a claim that the application has been fully verified or new defects reproduced.

| Area            | What exists in the code                                                                                                                                          | Opportunity                                                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Architecture    | SvelteKit/Node, SQLite/Drizzle, service modules under `src/lib/server/`, thin route entry points                                                                 | Keep the single-process installation and add bounded local data; no infrastructure migration is needed for the first phases.                  |
| Model selection | `routing/auto.ts` filters capabilities and ranks five profiles; `smart` uses reasoning/context/price heuristics, while `fast` and `strategy.ts` use last latency | Measure quality on saved tasks and use recent performance distributions instead of treating metadata or a single request as quality evidence. |
| Diagnostics     | `routing/preview.ts` returns a selection, ranked candidates, skip reasons and context fit; logs have request/session IDs                                         | Add a dashboard inspector and persist the actual attempt sequence, so an incident can be explained after routing conditions change.           |
| Evaluation      | `routes/(app)/bench/+page.svelte` sends one prompt to selected targets and keeps comparison results in component state                                           | Save datasets, assertions and run history; compare repeated runs and regressions. A new ping runner or side-by-side bench is unnecessary.     |
| Cost control    | `cost/service.ts` estimates input/output token cost; quotas query request logs; manual text pricing overrides and several caps already exist                     | Expose pricing confidence, preserve accounting independently of log retention, and reserve estimated spend for concurrent requests.           |
| Operations      | SQLite export/import, alerts, Prometheus metrics, request replay and header timeouts already exist                                                               | Improve restore guidance, request tracing, stream-idle handling and repeatable compatibility checks.                                          |
| First use       | `onboarding.ts` provides a three-step checklist; README has a curl example and launcher instructions                                                             | Guide the user through a successful call from their actual client and diagnose setup failures.                                                |
| Validation      | Numerous server specs and a separate catalog contract project; `e2e/gateway.e2e.ts` contains four smoke tests                                                    | Expand automated coverage around real gateway workflows as new capabilities ship. Test-file presence alone is not a passing baseline.         |

### Priority and sequence

Effort is relative: **S** = focused UI/docs or service work, **M** = a feature crossing
several modules, **L** = persistent data plus substantial gateway behavior. These are
scope estimates, not delivery dates. P0 is the recommended first release, P1 follows,
and P2 is conditional on actual use.

| Phase | Priority | Outcome                                            | Effort | Dependencies                                                          |
| ----- | -------- | -------------------------------------------------- | ------ | --------------------------------------------------------------------- |
| 16    | P0       | Explain routing and make client setup verifiable   | M      | Existing preview, onboarding and request IDs                          |
| 17    | P0       | Make spend accounting and limits more trustworthy  | L      | Existing cost, quota and logging services                             |
| 18    | P1       | Evaluate models on saved, repeatable tasks         | L      | Phase 17 accounting and explicit run budgets                          |
| 19    | P1       | Route using measured performance and user policies | L      | Phase 16 explanations, Phase 17 prices, Phase 18 quality data         |
| 20    | P1       | Improve daily self-hosted operation and diagnosis  | M–L    | Phase 16 attempt records; can otherwise follow Phase 17 independently |
| 21    | P2       | Close selected multimodal gaps                     | L      | Phase 17 accounting, Phase 20 compatibility coverage                  |

### Phase 16 — Route inspector and client setup

- [ ] **16.1 Route inspector (M).** Add a form around the existing preview service:
      model/alias/combo, request shape, purpose and a selected virtual key's restrictions.
      Show candidate order, eligibility reasons, context fit and price availability.
      Resolve aliases consistently with execution and keep preview free of provider calls
      and routing-state mutations. Unknown context or prices must be shown as unknown.
      **Done when:** the user can explain why a model was selected or rejected, and preview
      and execution use the same eligibility rules under identical inputs and state.
- [ ] **16.2 Request attempt timeline (M).** Group actual retries, fallback/bridge hops
      and pipeline/fusion steps under a gateway operation ID, retaining the external request
      ID for correlation. Show attempt status, provider/model, timing and estimated cost in
      the Logs detail. Include cache outcomes and cancellation. Reuse existing log/replay
      flows; raw prompt storage remains opt-in.
      **Done when:** one failed-then-successful request is understandable from a single
      detail view, with attempts distinguished from logical requests in counts.
- [ ] **16.3 Client setup assistant (S–M).** Extend the existing onboarding checklist with
      copyable base URL/model configuration, masked credential placeholders, a user-triggered
      connection test and actionable errors for auth, model addressing and unavailable
      targets. Start with curl and the clients actually used by the maintainer; verify each
      client's current configuration before adding a preset.
      **Done when:** a fresh installation can reach its first successful external-client
      request through the guide without exposing a stored provider secret.

Primary touchpoints: `routing/preview.ts`, `gateway/request-id.ts`, `logs/service.ts`,
`db/schema.ts`, `onboarding.ts`, the Logs and Settings pages.

### Phase 17 — Trustworthy cost and budget controls

- [ ] **17.1 Cost confidence and usage breakdown (M).** Distinguish known-free,
      estimated, partially priced and unknown cost in the UI, exports and gateway metadata.
      Preserve the pricing source/rates used at request time. Where a provider reports
      cached-input or other billable usage categories, normalize them with provider-specific
      fixtures and avoid counting overlapping token categories twice. Build on existing
      manual price overrides.
      **Done when:** unknown usage/pricing cannot appear as a confirmed zero-dollar call,
      and changing today's model price does not rewrite historical estimates.
- [ ] **17.2 Durable usage ledger and in-flight reservations (L).** Store accounting
      separately from prunable diagnostic logs. Atomically reserve estimated token/spend
      allowance before billable dispatch and reconcile it against reported usage. Include
      retries, bridge hops, pipeline/fusion calls and internal embedding/summarisation work;
      document which caller and gateway limits each consumes. Define expiry/recovery for
      abandoned reservations and explicit policies for missing usage or unknown prices.
      **Done when:** concurrent callers cannot all claim the same remaining estimated
      allowance, retries are charged once per actual attempt, and pruning request logs does
      not reset budget consumption. Estimated caps are not a guarantee about provider invoices.
- [ ] **17.3 Spend forecast and project labels (M).** Let keys carry a project label
      without introducing organizations or new login roles. Add project/key breakdowns,
      projected month-end spend and estimated days until a cap using recent daily usage.
      Show the sample window and suppress confident forecasts when data is sparse.
      **Done when:** a user can identify the project driving spend and inspect the
      assumptions behind a forecast; cached calls and unknown-cost calls remain distinguishable.

Primary touchpoints: `cost/service.ts`, `quota/`, `providers/budget.ts`,
`analytics/service.ts`, `db/schema.ts`, Keys, Budget and Analytics pages.

### Phase 18 — Saved evaluation suites

- [ ] **18.1 Persistent datasets and runs (L).** Extend `/bench` with named suites,
      JSON/CSV test-case import/export, saved prompt variables and run history. Snapshot
      dataset version, request parameters and resolved provider/model so a later run is
      comparable. Start with small coding, Bangla writing, extraction and tool-selection
      examples that the user can replace with their own tasks.
      **Done when:** a saved suite can be rerun after a reload and compared with an older run.
- [ ] **18.2 Quality assertions and comparison (M).** Start with exact/contains checks,
      JSON-schema validation, expected tool name/argument shape and manual ratings. Report
      pass rate, latency/TTFT where available, tokens and estimated cost together, including
      errors and sample counts. Add baseline-versus-candidate regression summaries; no
      arbitrary execution of generated code. An optional model judge can follow, with its
      rubric, model and additional cost visible.
      **Done when:** the user can choose the cheapest model meeting their suite's required
      checks, instead of equating the fastest response with the best answer.
- [ ] **18.3 Bounded execution and export (M).** Add concurrency and per-run spend limits,
      cancellation, progress and machine-readable result export. Eval calls must use an
      explicitly budgeted execution context; do not inherit unlimited internal access from
      the current playground path. Cancellation must stop pending work and abort active calls.
      **Done when:** a large suite stays within its configured estimated allowance, can be
      stopped, and retains completed results without silently rerunning paid requests.

Primary touchpoints: `/bench`, `/chat/api`, `db/schema.ts`, new evaluation service modules.
Keep this a small gateway evaluation feature. Promptfoo's
[test cases and assertions](https://www.promptfoo.dev/docs/configuration/guide/) provide
a useful reference for repeatable evaluation; interoperable exports can serve advanced
workflows without embedding an entire external evaluation platform.

### Phase 19 — Measured routing and explicit policies

- [ ] **19.1 Rolling performance statistics (M).** Track recent success rate, p50/p95
      latency, TTFT and sample age/count by provider/model and endpoint. Separate health
      probes, cache hits and comparable live request classes. Give sparse or stale samples a
      deterministic fallback so one fast ping cannot dominate production selection.
      **Done when:** the inspector shows the measurement window and a slow outlier does not
      alone redefine the preferred model.
- [ ] **19.2 Saved routing policies (L).** Add explicit constraints for estimated request
      cost, output-token reserve, required capabilities, context overflow behavior and
      preferred/excluded providers. Treat latency targets as preferences, not promises.
      Offer presets such as coding, Bangla writing and extraction that users can edit.
      Existing key ACLs, spend caps and provider health always remain authoritative.
      **Done when:** no eligible target produces a clear policy failure, and every ranked
      candidate has an explanation. Unknown pricing has an explicit policy, never an
      implicit assumption that the request is free.
- [ ] **19.3 Evaluation-informed recommendations (M).** Use Phase 18 results to recommend
      a model or combo per saved task suite, showing score, cost, sample count and evaluation
      age. Start with a preview and manual apply; retain previous configuration for rollback.
      **Done when:** a recommendation can be traced to actual task results and does not
      silently replace existing `auto/*` behavior. Avoid automatic live traffic experiments
      until offline comparisons demonstrate a benefit.

Primary touchpoints: `routing/auto.ts`, `strategy.ts`, `context.ts`, `preview.ts`,
`models/service.ts`, evaluation results, Settings and Combos pages.

### Phase 20 — Self-hosted operational confidence

- [ ] **20.1 Stream deadlines and concurrency controls (M).** Extend existing header
      timeouts with configurable stream-idle and overall request deadlines; bound concurrent
      upstream work per key/provider. Prefer a clear overload response to an unbounded queue.
      Preserve disconnect cancellation and the existing restrictions on resuming tool calls.
      **Done when:** a stalled stream releases resources, client cancellation stops upstream
      work, and retries/bridges share a bounded overall time budget.
- [ ] **20.2 Diagnostics and restore readiness (M).** Add a diagnostics panel for database
      size, retention, sync freshness and configuration checks, plus a sanitized support
      export. Extend existing backup/import with scheduled local snapshots, retention and
      restore validation. Explain that encrypted provider credentials require the matching
      encryption key and document its separate recovery procedure.
      **Done when:** a backup can be validated/restored into an isolated data directory,
      incompatible schema/key material is identified, and diagnostics exclude secrets and
      request bodies. Existing manual backup/import remains the foundation.
- [ ] **20.3 Compatibility suite and optional trace export (M–L).** Expand the four E2E
      smoke tests with isolated-database journeys for auth, key ACL/budgets, aliases,
      tool/structured-output translation, SSE cancellation, failover and restore. Use mock
      upstreams for deterministic checks and separate opt-in paid contract probes. Add
      optional OpenTelemetry export on top of Phase 16's attempt model only when external
      tracing is needed; prompts and tool payloads are excluded by default.
      **Done when:** supported endpoint/streaming combinations have a documented test matrix,
      and telemetry export failure cannot break gateway requests.

Primary touchpoints: `gateway/timeout.ts`, `proxy.ts`, `routing/failover.ts`,
`db/backup.ts`, `scheduler.ts`, `e2e/gateway.e2e.ts`, integration specs.
OpenTelemetry's [GenAI conventions](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/README.md)
are marked Development at review time; pin and document the chosen convention version
if implementing the exporter.

### Phase 21 — Selective multimodal completion

Proceed only if audio/image use becomes a regular workload. Ship each endpoint family
independently after measuring demand.

- [ ] **21.1 Audio/image pricing adapters (M–L).** Support manually configured rates
      first, by the actual billable unit: duration, characters, image count/size/quality or
      provider-reported usage. Persist the units and rate snapshot. Unknown units stay
      unknown and follow Phase 17's budget policy.
      **Done when:** supported fixture requests produce explainable estimates and unsupported
      pricing combinations remain clearly unpriced.
- [ ] **21.2 Endpoint-aware routing and retries (L).** Start with same-model embedding
      pools, validating vector dimensions and model identity before allowing fallback. Extend
      other families only with explicit endpoint/capability compatibility. For multipart or
      generation retries, define replay-size limits and provider idempotency behavior; do
      not automatically repeat an ambiguously completed billable generation.
      **Done when:** compatible requests fail over in tested cases without substituting
      incompatible embeddings or hiding the possibility of duplicate billing.
- [ ] **21.3 Multimodal playground tabs (M).** Add audio/image/embedding test inputs and
      output previews only for verified endpoint combinations. Show cost confidence, upload
      limits and cancel controls; keep uploads transient by default.
      **Done when:** each supported family can be exercised from the dashboard and traced
      to its request log without claiming universal provider support.

Primary touchpoints: `gateway/passthrough.ts`, `cost/service.ts`, provider definitions,
`routing/pool.ts`, `/v1/audio/*`, `/v1/images/*`, `/v1/embeddings` and the playground.

### Recommended first delivery

Start with **16.1 Route inspector → 16.3 Client setup assistant → 16.2 Attempt timeline**.
Then deliver Phase 17 before launching large saved evaluations or adaptive routing.
This creates a visible improvement quickly while building the accounting and evidence
needed for the larger features.

Track first-client-call completion, time to diagnose a failed request, the fraction of
requests with known/estimated/unknown cost, and evaluation pass rate per estimated
dollar. Establish baselines locally before setting numeric targets; no telemetry service
is required. Keep the existing Swiss UI, extend current pages before adding navigation,
and record shipped implementation details in `ROADMAP_ARCHIVE.md` as each item lands.

## ⛔ Out — retained scope boundaries (against model-mondol's "lean, own-machine" scope)

- **True multi-agent swarm orchestration** (roles, delegation, iteration, tool loops) —
  that is an agent framework, not a gateway. Run CrewAI / LangGraph / the Agents SDK as a
  separate app pointed at `/v1`.
- **Full context-relay** (`sessionId` + `context_handoffs` table + account-scoped cache
  continuity) — needs a stateful gateway; model-mondol is stateless by design and has no
  OAuth / subscription providers where it would matter.
- MITM proxy · MariaDB mirror / S3 off-site backup · SAML / OIDC enterprise login · i18n
  multi-locale · outbound egress proxy pools · prompt-compression codecs · desktop /
  Electron / PWA · MCP / A2A / ACP servers · plugin marketplace · memory & skills
  frameworks · cloud agents · guardrails framework (the single narrow redaction pass in
  8.6 is not one) · 300+ hand-curated provider roster · gamification.
