# External APIs

Every outbound HTTP call the gateway makes, what it is for, and where it lives in the code.

---

## 1. Providers

Three presets (Cohere, Agnes AI, OpenRouter) are defined in
[`src/lib/server/providers/defs.ts`](../src/lib/server/providers/defs.ts). Any other
OpenAI-compatible provider is added on the Providers page ("Custom provider") and stored
in the `provider_catalog` table (`slug`, `name`, `base_url`, `doc_url`).

---

## 2. Per-provider calls — made with the user's stored key

For each connected provider, base URL = `providers.base_url`. Auth is
`Authorization: Bearer <decrypted key>` where the key is one of the provider's `connections`
— discovery uses the first active one, a proxied request rotates them (`pickConnection()`)
— plus any `extraHeaders` from the registry (OpenRouter sends `HTTP-Referer` / `X-Title`).

| Call            | Path                               | Purpose                                                                                                                                                                                                                            | Code                                                                                                                                                         |
| --------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Validate key    | `GET {base_url}/models`            | connect-time check; 2xx = valid, 401/403 = bad key                                                                                                                                                                                 | [`providers/upstream.ts`](../src/lib/server/providers/upstream.ts) → `validateKey()`                                                                         |
| Discover models | `GET {base_url}/models`            | list models to upsert (including context length, capabilities, and free status when returned by the provider); missing models are flagged `missing`                                                                                | [`providers/upstream.ts`](../src/lib/server/providers/upstream.ts) → `fetchModels()`, driven by [`models/discover.ts`](../src/lib/server/models/discover.ts) |
| Chat completion | `POST {base_url}/chat/completions` | the proxied request; `model` is rewritten to the upstream id, `stream_options.include_usage` is added on streams. A `combo/<name>` request walks up to 3 targets in [`routing/failover.ts`](../src/lib/server/routing/failover.ts) | [`gateway/proxy.ts`](../src/lib/server/gateway/proxy.ts) → `forwardChatCompletion()`                                                                         |

---

## Timeouts

| Call                                    | Timeout                                                                                                                                             |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Key validation                          | 15 s                                                                                                                                                |
| Model discovery                         | 30 s                                                                                                                                                |
| Chat completion (probe / "Test" button) | 30 s                                                                                                                                                |
| Chat completion (real request)          | `REQUEST_TIMEOUT_MS` env if set (time to response headers only; does not cap a running stream), otherwise none — bounded by the client's connection |
