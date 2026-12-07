import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, getTestSqlite } from '../db/client';
import { providers, requestLogs, virtualKeys } from '../db/schema';
import {
	DEFAULT_LOG_RETENTION_DAYS,
	deleteSetting,
	logRetentionDays,
	setSetting,
	SETTING_KEYS
} from '../settings';
import { modelThroughput, pruneRequestLogs, requestLogLine, sessionSummary } from './service';

const DAY = 86_400_000;

beforeEach(() => {
	getTestSqlite().exec('DELETE FROM request_logs');
});

function seedLog(ageDays: number) {
	db.insert(requestLogs)
		.values({ endpoint: '/v1/chat/completions', createdAt: new Date(Date.now() - ageDays * DAY) })
		.run();
}

function seedRequest(v: {
	model: string;
	completionTokens: number | null;
	latencyMs: number | null;
	ageMs: number;
	endpoint?: string;
}) {
	db.insert(requestLogs)
		.values({
			model: v.model,
			endpoint: v.endpoint ?? '/v1/chat/completions',
			completionTokens: v.completionTokens,
			latencyMs: v.latencyMs,
			createdAt: new Date(Date.now() - v.ageMs)
		})
		.run();
}

const count = () =>
	(getTestSqlite().prepare('SELECT count(*) n FROM request_logs').get() as { n: number }).n;

describe('pruneRequestLogs', () => {
	it('deletes rows older than the retention window and keeps the rest', () => {
		seedLog(45);
		seedLog(31);
		seedLog(10);
		seedLog(0);

		expect(pruneRequestLogs(30)).toBe(2);
		expect(count()).toBe(2);
	});

	it('is a no-op for a retention of 0 (keep forever)', () => {
		seedLog(400);
		expect(pruneRequestLogs(0)).toBe(0);
		expect(count()).toBe(1);
	});

	it('rejects a negative or non-integer window', () => {
		seedLog(400);
		expect(pruneRequestLogs(-5)).toBe(0);
		expect(pruneRequestLogs(1.5)).toBe(0);
		expect(count()).toBe(1);
	});
});

describe('modelThroughput', () => {
	it('uses the most recent real request and computes tokens per second', () => {
		seedRequest({ model: 'groq/a', completionTokens: 100, latencyMs: 4000, ageMs: 10_000 });
		seedRequest({ model: 'groq/a', completionTokens: 600, latencyMs: 2000, ageMs: 1_000 });

		const map = modelThroughput();
		expect(map.get('groq/a')).toBeCloseTo(300);
	});

	it('ignores probes and rows with no token or latency figure', () => {
		seedRequest({
			model: 'groq/b',
			completionTokens: 999,
			latencyMs: 100,
			ageMs: 1_000,
			endpoint: '/probe'
		});
		seedRequest({ model: 'groq/c', completionTokens: 0, latencyMs: 2000, ageMs: 1_000 });
		seedRequest({ model: 'groq/d', completionTokens: 50, latencyMs: null, ageMs: 1_000 });

		const map = modelThroughput();
		expect(map.has('groq/b')).toBe(false);
		expect(map.has('groq/c')).toBe(false);
		expect(map.has('groq/d')).toBe(false);
	});
});

describe('sessionSummary', () => {
	it('aggregates a session: turns, tokens, fallbacks, span', () => {
		db.insert(requestLogs)
			.values([
				{
					sessionId: 's1',
					endpoint: '/v1/chat/completions',
					ok: true,
					totalTokens: 100,
					createdAt: new Date(Date.now() - 600_000)
				},
				{
					sessionId: 's1',
					endpoint: '/v1/chat/completions',
					ok: false,
					totalTokens: 0,
					createdAt: new Date(Date.now() - 300_000)
				},
				{
					sessionId: 's1',
					endpoint: '/v1/chat/completions',
					ok: true,
					totalTokens: 50,
					createdAt: new Date()
				},
				{ sessionId: 's2', endpoint: '/v1/chat/completions', ok: true, totalTokens: 9 }
			])
			.run();

		const s = sessionSummary('s1')!;
		expect(s.turns).toBe(3);
		expect(s.tokens).toBe(150);
		expect(s.fallbacks).toBe(1);
		expect(sessionSummary('nope')).toBeNull();
	});
});

describe('requestLogLine', () => {
	it('flattens an entry and resolves the provider slug and key name', () => {
		const sqlite = getTestSqlite();
		sqlite.pragma('foreign_keys = OFF');
		sqlite.exec('DELETE FROM providers');
		sqlite.exec('DELETE FROM virtual_keys');
		sqlite.pragma('foreign_keys = ON');
		const p = db
			.insert(providers)
			.values({ slug: 'logspec', name: 'LogSpec', baseUrl: 'https://ls.test', status: 'valid' })
			.returning()
			.get();
		const k = db
			.insert(virtualKeys)
			.values({ name: 'my-agent', keyHash: `h-${Date.now()}`, keyLast4: '1234' })
			.returning()
			.get();

		const line = requestLogLine({
			virtualKeyId: k.id,
			providerId: p.id,
			model: 'groq/llama',
			endpoint: '/v1/chat/completions',
			statusCode: 200,
			ok: true,
			stream: true,
			latencyMs: 812,
			totalTokens: 1540,
			requestId: 'req_abc123'
		});

		expect(line).toMatchObject({
			msg: 'gateway_request',
			endpoint: '/v1/chat/completions',
			model: 'groq/llama',
			provider: 'logspec',
			key: 'my-agent',
			status: 200,
			ok: true,
			stream: true,
			latency_ms: 812,
			total_tokens: 1540,
			session_id: null,
			request_id: 'req_abc123',
			error: null
		});

		db.delete(virtualKeys).where(eq(virtualKeys.id, k.id)).run();
		db.delete(providers).where(eq(providers.id, p.id)).run();
	});

	it('leaves provider and key null when the entry has no ids', () => {
		const line = requestLogLine({ endpoint: '/v1/chat/completions' });
		expect(line.provider).toBeNull();
		expect(line.key).toBeNull();
		expect(line.ok).toBe(false);
	});
});

describe('logRetentionDays', () => {
	it('falls back to the default for missing or invalid values', () => {
		deleteSetting(SETTING_KEYS.logRetentionDays);
		expect(logRetentionDays()).toBe(DEFAULT_LOG_RETENTION_DAYS);

		setSetting(SETTING_KEYS.logRetentionDays, 'nonsense');
		expect(logRetentionDays()).toBe(DEFAULT_LOG_RETENTION_DAYS);

		setSetting(SETTING_KEYS.logRetentionDays, '0');
		expect(logRetentionDays()).toBe(0);

		setSetting(SETTING_KEYS.logRetentionDays, '7');
		expect(logRetentionDays()).toBe(7);

		deleteSetting(SETTING_KEYS.logRetentionDays);
	});
});
