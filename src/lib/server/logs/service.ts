import { desc, eq, gte, isNotNull, lt, sql } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import { providers, requestLogs, virtualKeys, type NewRequestLog } from '$lib/server/db/schema';
import { LOG_FORMAT } from '$lib/server/env';

type LogEntry = Omit<NewRequestLog, 'id' | 'createdAt'>;

const slugCache = new Map<string, string>();
const keyNameCache = new Map<string, string>();

function providerSlugOf(id: string | null | undefined): string | null {
	if (!id) {
		return null;
	}
	let slug = slugCache.get(id);
	if (slug === undefined) {
		slug = db
			.select({ slug: providers.slug })
			.from(providers)
			.where(eq(providers.id, id))
			.get()?.slug;
		if (slug !== undefined) {
			slugCache.set(id, slug);
		}
	}
	return slug ?? id;
}

function keyNameOf(id: string | null | undefined): string | null {
	if (!id) {
		return null;
	}
	let name = keyNameCache.get(id);
	if (name === undefined) {
		name = db
			.select({ name: virtualKeys.name })
			.from(virtualKeys)
			.where(eq(virtualKeys.id, id))
			.get()?.name;
		if (name !== undefined) {
			keyNameCache.set(id, name);
		}
	}
	return name ?? null;
}

export function requestLogLine(entry: LogEntry): Record<string, unknown> {
	return {
		msg: 'gateway_request',
		endpoint: entry.endpoint,
		model: entry.model ?? null,
		provider: providerSlugOf(entry.providerId),
		key: keyNameOf(entry.virtualKeyId),
		status: entry.statusCode ?? null,
		ok: entry.ok ?? false,
		stream: entry.stream ?? false,
		latency_ms: entry.latencyMs ?? null,
		ttft_ms: entry.ttftMs ?? null,
		prompt_tokens: entry.promptTokens ?? null,
		completion_tokens: entry.completionTokens ?? null,
		total_tokens: entry.totalTokens ?? null,
		session_id: entry.sessionId ?? null,
		request_id: entry.requestId ?? null,
		error: entry.error ?? null
	};
}

export function insertRequestLog(entry: LogEntry): void {
	db.insert(requestLogs).values(entry).run();
	if (LOG_FORMAT === 'json' && typeof process !== 'undefined' && process.stdout?.write) {
		try {
			process.stdout.write(
				JSON.stringify({ ts: new Date().toISOString(), ...requestLogLine(entry) }) + '\n'
			);
		} catch (err) {
			console.error('[logs] failed to write structured log:', err);
		}
	}
}

export function pruneRequestLogs(retentionDays: number): number {
	if (!Number.isInteger(retentionDays) || retentionDays <= 0) {
		return 0;
	}
	const cutoff = new Date(Date.now() - retentionDays * 86_400_000);
	return db.delete(requestLogs).where(lt(requestLogs.createdAt, cutoff)).run().changes;
}

export interface LogRow {
	id: string;
	model: string | null;
	endpoint: string;
	statusCode: number | null;
	ok: boolean;
	stream: boolean;
	latencyMs: number | null;
	ttftMs: number | null;
	totalTokens: number | null;
	sessionId: string | null;
	requestId: string | null;
	error: string | null;
	strippedFields: string[] | null;
	keptFields: string[] | null;
	createdAt: Date;
	keyName: string | null;
}

export function listRequestLogs(
	opts: { limit?: number; offset?: number; sessionId?: string } = {}
): LogRow[] {
	const limit = Math.min(opts.limit ?? 100, 500);
	return db
		.select({
			id: requestLogs.id,
			model: requestLogs.model,
			endpoint: requestLogs.endpoint,
			statusCode: requestLogs.statusCode,
			ok: requestLogs.ok,
			stream: requestLogs.stream,
			latencyMs: requestLogs.latencyMs,
			ttftMs: requestLogs.ttftMs,
			totalTokens: requestLogs.totalTokens,
			sessionId: requestLogs.sessionId,
			requestId: requestLogs.requestId,
			error: requestLogs.error,
			strippedFields: requestLogs.strippedFields,
			keptFields: requestLogs.keptFields,
			createdAt: requestLogs.createdAt,
			keyName: virtualKeys.name
		})
		.from(requestLogs)
		.leftJoin(virtualKeys, eq(requestLogs.virtualKeyId, virtualKeys.id))
		.where(opts.sessionId ? eq(requestLogs.sessionId, opts.sessionId) : undefined)
		.orderBy(desc(requestLogs.createdAt))
		.limit(limit)
		.offset(opts.offset ?? 0)
		.all();
}

export interface SessionSummary {
	sessionId: string;
	turns: number;
	tokens: number;
	fallbacks: number;
	firstAt: Date;
	lastAt: Date;
}

export function sessionSummary(sessionId: string): SessionSummary | null {
	const row = db
		.select({
			turns: sql<number>`count(*)`,
			tokens: sql<number>`coalesce(sum(${requestLogs.totalTokens}), 0)`,
			fallbacks: sql<number>`sum(case when ${requestLogs.endpoint} = '/v1/chat/completions' and not ${requestLogs.ok} then 1 else 0 end)`,
			firstAt: sql<number>`min(${requestLogs.createdAt})`,
			lastAt: sql<number>`max(${requestLogs.createdAt})`
		})
		.from(requestLogs)
		.where(eq(requestLogs.sessionId, sessionId))
		.get();
	if (!row || row.turns === 0) {
		return null;
	}
	return {
		sessionId,
		turns: row.turns,
		tokens: row.tokens,
		fallbacks: row.fallbacks ?? 0,
		firstAt: new Date(row.firstAt),
		lastAt: new Date(row.lastAt)
	};
}

export function modelThroughput(): Map<string, number> {
	const rows = db
		.select({
			model: requestLogs.model,
			completionTokens: requestLogs.completionTokens,
			latencyMs: requestLogs.latencyMs,
			at: sql<number>`max(${requestLogs.createdAt})`
		})
		.from(requestLogs)
		.where(
			sql`${requestLogs.model} is not null and ${requestLogs.endpoint} <> '/probe' and ${requestLogs.completionTokens} > 0 and ${requestLogs.latencyMs} > 0`
		)
		.groupBy(requestLogs.model)
		.all();

	const map = new Map<string, number>();
	for (const r of rows) {
		if (r.model && r.completionTokens && r.latencyMs) {
			map.set(r.model, (r.completionTokens / r.latencyMs) * 1000);
		}
	}
	return map;
}

export interface KeyUsage {
	requests: number;
	tokens: number;
}

export function keyUsage(): Map<string, KeyUsage> {
	const rows = db
		.select({
			keyId: requestLogs.virtualKeyId,
			requests: sql<number>`count(*)`,
			tokens: sql<number>`coalesce(sum(${requestLogs.totalTokens}), 0)`
		})
		.from(requestLogs)
		.where(isNotNull(requestLogs.virtualKeyId))
		.groupBy(requestLogs.virtualKeyId)
		.all();

	const map = new Map<string, KeyUsage>();
	for (const r of rows) {
		if (r.keyId) {
			map.set(r.keyId, {
				requests: r.requests,
				tokens: r.tokens
			});
		}
	}
	return map;
}

export interface UsageStats {
	requestsToday: number;
	okToday: number;
	avgLatencyMs: number | null;
	tokensToday: number;
}

export function usageToday(): UsageStats {
	const since = new Date();
	since.setHours(0, 0, 0, 0);

	const row = db
		.select({
			requests: sql<number>`count(*)`,
			ok: sql<number>`sum(case when ${requestLogs.ok} then 1 else 0 end)`,
			avgLatency: sql<number | null>`avg(${requestLogs.latencyMs})`,
			tokens: sql<number | null>`sum(${requestLogs.totalTokens})`
		})
		.from(requestLogs)
		.where(gte(requestLogs.createdAt, since))
		.get();

	return {
		requestsToday: row?.requests ?? 0,
		okToday: row?.ok ?? 0,
		avgLatencyMs: row?.avgLatency ? Math.round(row.avgLatency) : null,
		tokensToday: row?.tokens ?? 0
	};
}
