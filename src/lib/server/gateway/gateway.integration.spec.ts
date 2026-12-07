import { createServer, type Server } from 'node:http';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import type BetterSqlite3 from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DATABASE_PATH } from '../env';
import { db, getTestSqlite } from '../db/client';
import { combos, comboTargets, connections, models, providers, virtualKeys } from '../db/schema';
import { encryptSecret } from '../crypto';
import { INTERNAL_CONTEXT } from '../auth/virtual-keys';
import { discoverProvider } from '../models/discover';
import { findModel, listModels, recordModelHealth } from '../models/service';
import { listRequestLogs, sessionSummary } from '../logs/service';
import { getProvider } from '../providers/service';
import { resetRateWindows } from '../quota/service';
import { CIRCUIT_THRESHOLD, providerAvailability } from '../routing/resilience';
import { handleMessages } from './anthropic';
import { handleChatCompletions } from './chat';

let upstream: Server;
let upstreamUrl: string;

function wipeDb(sqlite: BetterSqlite3.Database) {
	sqlite.pragma('foreign_keys = OFF');
	for (const t of [
		'request_logs',
		'connections',
		'combo_targets',
		'combos',
		'models',
		'providers',
		'virtual_keys',
		'sessions'
	]) {
		sqlite.exec(`DELETE FROM ${t}`);
	}
	sqlite.pragma('foreign_keys = ON');
}

beforeAll(async () => {
	upstream = createServer((req, res) => {
		if (req.url === '/models') {
			res.setHeader('content-type', 'application/json');
			res.end(JSON.stringify({ data: [{ id: 'tiny-1', context_length: 4096 }] }));
			return;
		}
		if (req.url === '/chat/completions') {
			let raw = '';
			req.on('data', (c) => (raw += c));
			req.on('end', () => {
				const body = JSON.parse(raw);
				if (typeof body.model === 'string' && body.model.includes('boom')) {
					res.statusCode = 500;
					res.setHeader('content-type', 'application/json');
					res.end(JSON.stringify({ error: { message: 'boom' } }));
					return;
				}
				if (typeof body.model === 'string' && body.model.includes('reject')) {
					res.statusCode = 400;
					res.setHeader('content-type', 'application/json');
					res.end(JSON.stringify({ error: { message: 'bad request' } }));
					return;
				}
				if (body.stream) {
					res.setHeader('content-type', 'text/event-stream');
					res.write('data: {"choices":[{"delta":{"content":"hi"}}]}\n\n');
					res.write(
						'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"total_tokens":7}}\n\n'
					);
					res.write('data: [DONE]\n\n');
					res.end();
				} else {
					res.setHeader('content-type', 'application/json');
					res.end(
						JSON.stringify({
							choices: [{ message: { content: 'hi' } }],
							usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 }
						})
					);
				}
			});
			return;
		}
		res.statusCode = 404;
		res.end();
	});
	await new Promise<void>((r) => upstream.listen(0, r));
	const addr = upstream.address();
	upstreamUrl = `http://localhost:${typeof addr === 'object' && addr ? addr.port : 0}`;

	wipeDb(getTestSqlite());
});

afterAll(() => {
	upstream?.close();
	const sqlite = getTestSqlite();
	wipeDb(sqlite);
	sqlite.close();
	rmSync(resolve(DATABASE_PATH), { force: true });
	rmSync(resolve(DATABASE_PATH + '-shm'), { force: true });
	rmSync(resolve(DATABASE_PATH + '-wal'), { force: true });
});

function seedProvider() {
	const enc = encryptSecret('test-key');
	const provider = db
		.insert(providers)
		.values({ slug: 'groq', name: 'Fake', baseUrl: upstreamUrl, status: 'valid' })
		.returning()
		.get();
	db.insert(connections)
		.values({
			providerId: provider.id,
			keyCiphertext: enc.ciphertext,
			keyIv: enc.iv,
			keyAuthTag: enc.authTag,
			keyLast4: 'key1'
		})
		.run();
	return provider;
}

describe('gateway integration', () => {
	it('discovers models from a provider and resets dead models on resync', async () => {
		const provider = seedProvider();
		const result = await discoverProvider(provider);
		expect(result.discovered).toBe(1);

		const refs = listModels().map((m) => m.ref);
		expect(refs).toContain('groq/tiny-1');

		recordModelHealth(provider.id, 'tiny-1', { health: 'dead' });
		expect(findModel(provider.id, 'tiny-1')?.health).toBe('dead');

		await discoverProvider(provider);
		expect(findModel(provider.id, 'tiny-1')?.health).toBe('untested');
	});

	it('forwards a non-streaming completion, logs it and marks the model alive', async () => {
		const res = await handleChatCompletions(
			new Request('http://gw/v1/chat/completions', {
				method: 'POST',
				headers: { 'x-request-id': 'trace-42' },
				body: JSON.stringify({ model: 'groq/tiny-1', messages: [{ role: 'user', content: 'yo' }] })
			}),
			INTERNAL_CONTEXT
		);
		expect(res.status).toBe(200);
		expect(res.headers.get('x-gateway-decision')).toMatch(
			/^provider=groq; model=tiny-1; strategy=direct; attempt=1; upstream_ms=\d+$/
		);
		expect(res.headers.get('x-request-id')).toBe('trace-42');
		expect((await res.json()).usage.total_tokens).toBe(7);

		expect(listModels().find((m) => m.ref === 'groq/tiny-1')?.health).toBe('alive');

		const log = listRequestLogs()[0];
		expect(log.model).toBe('groq/tiny-1');
		expect(log.ok).toBe(true);
		expect(log.totalTokens).toBe(7);
		expect(log.requestId).toBe('trace-42');
	});

	it('retries a direct request once on a transient 5xx, then surfaces it', async () => {
		const before = listRequestLogs().filter((l) => l.model === 'groq/boom-direct').length;
		const res = await handleChatCompletions(
			new Request('http://gw/v1/chat/completions', {
				method: 'POST',
				body: JSON.stringify({
					model: 'groq/boom-direct',
					messages: [{ role: 'user', content: 'x' }]
				})
			}),
			INTERNAL_CONTEXT
		);
		expect(res.status).toBe(500);
		expect(res.headers.get('x-gateway-error-source')).toBe('upstream');
		const after = listRequestLogs().filter((l) => l.model === 'groq/boom-direct').length;
		expect(after - before).toBe(2);
	});

	it('tags a gateway-side rejection as X-Gateway-Error-Source: gateway', async () => {
		const res = await handleChatCompletions(
			new Request('http://gw/v1/chat/completions', { method: 'POST', body: 'not json' }),
			INTERNAL_CONTEXT
		);
		expect(res.status).toBe(400);
		expect(res.headers.get('x-gateway-error-source')).toBe('gateway');
	});

	it('does not retry a direct request on a permanent 4xx and keeps model healthy', async () => {
		const p = db.select().from(providers).where(eq(providers.slug, 'groq')).get()!;
		db.insert(models)
			.values({ providerId: p.id, modelId: 'reject-direct', displayName: 'r', health: 'alive' })
			.onConflictDoNothing()
			.run();

		const before = listRequestLogs().filter((l) => l.model === 'groq/reject-direct').length;
		const res = await handleChatCompletions(
			new Request('http://gw/v1/chat/completions', {
				method: 'POST',
				body: JSON.stringify({
					model: 'groq/reject-direct',
					messages: [{ role: 'user', content: 'x' }]
				})
			}),
			INTERNAL_CONTEXT
		);
		expect(res.status).toBe(400);
		const after = listRequestLogs().filter((l) => l.model === 'groq/reject-direct').length;
		expect(after - before).toBe(1);
		expect(findModel(p.id, 'reject-direct')?.health).toBe('alive');
	});

	it('does not mark healthy models dead when the client aborts', async () => {
		const p = getProvider('groq')!;
		const ctrl = new AbortController();
		ctrl.abort();
		const res = await handleChatCompletions(
			new Request('http://gw/v1/chat/completions', {
				method: 'POST',
				signal: ctrl.signal,
				body: JSON.stringify({ model: 'groq/tiny-1', messages: [{ role: 'user', content: 'yo' }] })
			}),
			INTERNAL_CONTEXT
		);
		expect(res.status).toBe(499);
		expect(findModel(p.id, 'tiny-1')?.health).toBe('alive');
	});

	it('generates an x-request-id when the client sends none', async () => {
		const res = await handleChatCompletions(
			new Request('http://gw/v1/chat/completions', {
				method: 'POST',
				body: JSON.stringify({ model: 'groq/tiny-1', messages: [{ role: 'user', content: 'yo' }] })
			}),
			INTERNAL_CONTEXT
		);
		expect(res.headers.get('x-request-id')).toMatch(/^req_/);
	});

	it('serves /v1/messages by translating to and from the chat path', async () => {
		const res = await handleMessages(
			new Request('http://gw/v1/messages', {
				method: 'POST',
				body: JSON.stringify({
					model: 'groq/tiny-1',
					system: 'be brief',
					max_tokens: 16,
					messages: [{ role: 'user', content: 'yo' }]
				})
			}),
			INTERNAL_CONTEXT
		);
		expect(res.status).toBe(200);
		const payload = await res.json();
		expect(payload.type).toBe('message');
		expect(payload.role).toBe('assistant');
		expect(payload.content).toEqual([{ type: 'text', text: 'hi' }]);
		expect(payload.usage).toEqual({ input_tokens: 3, output_tokens: 4 });
		expect(res.headers.get('x-gateway-decision')).toMatch(/provider=groq; model=tiny-1/);
	});

	it('translates a /v1/messages stream into Anthropic SSE events', async () => {
		const res = await handleMessages(
			new Request('http://gw/v1/messages', {
				method: 'POST',
				body: JSON.stringify({
					model: 'groq/tiny-1',
					max_tokens: 8,
					stream: true,
					messages: [{ role: 'user', content: 'yo' }]
				})
			}),
			INTERNAL_CONTEXT
		);
		expect(res.headers.get('content-type')).toContain('text/event-stream');
		const body = await res.text();
		expect(body).toContain('event: message_start');
		expect(body).toContain('event: content_block_delta');
		expect(body).toContain('"text":"hi"');
		expect(body).toContain('event: message_stop');
	});

	it('translates a chat-path error into the Anthropic error shape', async () => {
		const res = await handleMessages(
			new Request('http://gw/v1/messages', {
				method: 'POST',
				body: JSON.stringify({
					model: 'ghost/model',
					max_tokens: 8,
					messages: [{ role: 'user', content: 'hi' }]
				})
			}),
			INTERNAL_CONTEXT
		);
		expect(res.status).toBe(404);
		const payload = await res.json();
		expect(payload.type).toBe('error');
		expect(payload.error.message).toMatch(/ghost/);
	});

	it('403s a model the key ACL does not allow', async () => {
		const scoped = {
			...INTERNAL_CONTEXT,
			internal: false,
			id: null,
			allowedModels: ['groq/other']
		};

		const res = await handleChatCompletions(
			new Request('http://gw/v1/chat/completions', {
				method: 'POST',
				body: JSON.stringify({ model: 'groq/tiny-1', messages: [{ role: 'user', content: 'x' }] })
			}),
			scoped
		);
		expect(res.status).toBe(403);
		expect((await res.json()).error.type).toBe('permission_error');
	});

	it('streams SSE and records TTFT + usage on completion', async () => {
		const res = await handleChatCompletions(
			new Request('http://gw/v1/chat/completions', {
				method: 'POST',
				body: JSON.stringify({
					model: 'groq/tiny-1',
					stream: true,
					messages: [{ role: 'user', content: 'yo' }]
				})
			}),
			INTERNAL_CONTEXT
		);
		expect(res.headers.get('content-type')).toContain('text/event-stream');
		expect(res.headers.get('x-gateway-decision')).toMatch(
			/^provider=groq; model=tiny-1; strategy=direct; attempt=1; upstream_ms=\d+$/
		);
		const text = await res.text();
		expect(text).toContain('data: [DONE]');

		let streamLog;
		for (let i = 0; i < 50 && !streamLog; i++) {
			streamLog = listRequestLogs().find((l) => l.stream);
			if (!streamLog) {
				await new Promise((r) => setTimeout(r, 20));
			}
		}
		expect(streamLog?.totalTokens).toBe(7);
	});

	it('rejects an unknown provider', async () => {
		const res = await handleChatCompletions(
			new Request('http://gw/v1/chat/completions', {
				method: 'POST',
				body: JSON.stringify({ model: 'nope/x', messages: [] })
			}),
			INTERNAL_CONTEXT
		);
		expect(res.status).toBe(404);
	});

	it('records the x-session-id header on the log', async () => {
		await handleChatCompletions(
			new Request('http://gw/v1/chat/completions', {
				method: 'POST',
				headers: { 'x-session-id': 'sess-42' },
				body: JSON.stringify({ model: 'groq/tiny-1', messages: [{ role: 'user', content: 'yo' }] })
			}),
			INTERNAL_CONTEXT
		);
		expect(sessionSummary('sess-42')?.turns).toBeGreaterThan(0);
	});

	it('429s a keyed request that exceeds its per-minute rate', async () => {
		db.insert(virtualKeys)
			.values({ id: 'rk', name: 'rk', keyHash: 'rkh', keyLast4: 'rk', rpmLimit: 1 })
			.run();
		resetRateWindows();

		const ctx = {
			id: 'rk',
			name: 'rk',
			allowedProviders: null,
			allowedModels: null,
			allowedCombos: null,
			internal: false,
			limits: {
				rpm: 1,
				tpm: null
			}
		};
		const req = () =>
			handleChatCompletions(
				new Request('http://gw/v1/chat/completions', {
					method: 'POST',
					body: JSON.stringify({
						model: 'groq/tiny-1',
						messages: [{ role: 'user', content: 'yo' }]
					})
				}),
				ctx
			);
		expect((await req()).status).toBe(200);
		const blocked = await req();
		expect(blocked.status).toBe(429);
		expect((await blocked.json()).error.type).toBe('rate_limit_exceeded');
		expect(blocked.headers.get('retry-after')).toBeTruthy();
	});
});

function chat(model: string) {
	return handleChatCompletions(
		new Request('http://gw/v1/chat/completions', {
			method: 'POST',
			body: JSON.stringify({ model, messages: [{ role: 'user', content: 'yo' }] })
		}),
		INTERNAL_CONTEXT
	);
}

describe('combo failover', () => {
	beforeAll(() => {
		wipeDb(getTestSqlite());
		const provider = seedProvider();
		for (const modelId of ['boom-1', 'tiny-1', 'dead-1']) {
			db.insert(models)
				.values({
					providerId: provider.id,
					modelId,
					displayName: modelId,
					health: modelId === 'dead-1' ? 'dead' : 'untested'
				})
				.run();
		}
		const chain = db.insert(combos).values({ name: 'chain' }).returning().get();
		db.insert(comboTargets)
			.values([
				{ comboId: chain.id, providerSlug: 'groq', modelId: 'boom-1', position: 0 },
				{ comboId: chain.id, providerSlug: 'groq', modelId: 'tiny-1', position: 1 }
			])
			.run();
		const dead = db.insert(combos).values({ name: 'all-dead' }).returning().get();
		db.insert(comboTargets)
			.values({ comboId: dead.id, providerSlug: 'groq', modelId: 'dead-1', position: 0 })
			.run();
	});

	it('fails over to the next target and names the attempt in the decision header', async () => {
		const res = await chat('combo/chain');
		expect(res.status).toBe(200);
		expect(res.headers.get('x-gateway-decision')).toMatch(
			/^provider=groq; model=tiny-1; strategy=priority; attempt=2; upstream_ms=\d+$/
		);
		expect((await res.json()).usage.total_tokens).toBe(7);
	});

	it('fails over streaming requests before first byte on transient upstream errors', async () => {
		db.update(models).set({ health: 'untested' }).where(eq(models.modelId, 'boom-1')).run();

		const res = await handleChatCompletions(
			new Request('http://gw/v1/chat/completions', {
				method: 'POST',
				body: JSON.stringify({
					model: 'combo/chain',
					stream: true,
					messages: [{ role: 'user', content: 'yo' }]
				})
			}),
			INTERNAL_CONTEXT
		);
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toContain('text/event-stream');
		expect(res.headers.get('x-gateway-decision')).toMatch(
			/^provider=groq; model=tiny-1; strategy=priority; attempt=2; upstream_ms=\d+$/
		);
		expect(await res.text()).toContain('data: [DONE]');
	});

	it('returns 503 when every target is dead', async () => {
		const res = await chat('combo/all-dead');
		expect(res.status).toBe(503);
	});

	it('returns 404 for an undefined combo', async () => {
		const res = await chat('combo/ghost');
		expect(res.status).toBe(404);
	});

	it('opens the provider circuit after repeated failures and the combo then 503s', async () => {
		for (let i = 0; i < CIRCUIT_THRESHOLD; i++) {
			await chat('groq/boom-1');
		}

		expect(providerAvailability(getProvider('groq')!).reason).toBe('circuit_open');
		const res = await chat('combo/chain');
		expect(res.status).toBe(503);
	});
});
