import type { VirtualKeyContext } from '$lib/server/auth/virtual-keys';
import { authHeaders } from '$lib/server/providers/upstream';
import {
	connectionApiKey,
	pickConnection,
	recordConnectionOutcome
} from '$lib/server/providers/connections';
import { getProviderDef } from '$lib/server/providers/registry';
import { recordModelHealth, statusToHealth } from '$lib/server/models/service';
import { parseRetryAfter, recordUpstreamOutcome } from '$lib/server/routing/resilience';
import { recordTokens } from '$lib/server/quota/service';
import { insertRequestLog } from '$lib/server/logs/service';
import { applyCompat, filterBodyFields, mergeCompat, type BodyFieldPolicy } from './compat';
import { getSetting, SETTING_KEYS } from '$lib/server/settings';
import { abortWithTimeout, isTimeout } from './timeout';
import { REQUEST_TIMEOUT_MS } from '$lib/server/env';
import { ERROR_SOURCE_HEADER, GatewayError, type ResolvedTarget } from './resolve';
import { HTTP_STATUS } from '$lib/http-status';

interface Usage {
	prompt_tokens?: number;
	completion_tokens?: number;
	total_tokens?: number;
}

export interface DecisionMeta {
	strategy: string;
	attempt: number;
}

export interface ForwardOptions {
	target: ResolvedTarget;
	body: Record<string, unknown>;
	key: VirtualKeyContext;
	signal?: AbortSignal;
	endpoint: string;
	decision?: DecisionMeta;
	sessionId?: string | null;
	requestId?: string | null;
	probe?: boolean;
}

function shouldRecordModelHealth(status: number, probe: boolean | undefined): boolean {
	if (probe) {
		return true;
	}
	return (
		(status >= HTTP_STATUS.OK && status < HTTP_STATUS.MULTIPLE_CHOICES) ||
		status === HTTP_STATUS.TOO_MANY_REQUESTS ||
		status === HTTP_STATUS.NOT_FOUND ||
		status >= HTTP_STATUS.INTERNAL_SERVER_ERROR
	);
}

function totalTokensOf(usage: Usage | undefined): number | null {
	if (!usage) {
		return null;
	}
	if (typeof usage.total_tokens === 'number' && usage.total_tokens > 0) {
		return usage.total_tokens;
	}
	if (usage.prompt_tokens != null || usage.completion_tokens != null) {
		const sum = (usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0);
		return sum > 0 ? sum : null;
	}
	return null;
}

export async function forwardChatCompletion(opts: ForwardOptions): Promise<Response> {
	const { target, signal } = opts;
	const def = getProviderDef(target.provider.slug);
	const providerName = def?.name ?? target.provider.name;
	const stream = opts.body.stream === true;

	const policy: BodyFieldPolicy =
		getSetting(SETTING_KEYS.bodyFieldPolicy) === 'pass' ? 'pass' : 'strip';

	const rebased = { ...opts.body, model: target.modelId };
	const compatProfile = mergeCompat(
		def?.compat,
		target.provider.compat as Parameters<typeof mergeCompat>[1]
	);
	const compat = applyCompat(rebased, compatProfile);
	const filtered = filterBodyFields(compat.body, policy, compatProfile?.passthroughFields);
	const body = filtered.body;

	const startedAt = Date.now();
	const connection = pickConnection(target.provider.id, target.connectionId);
	if (!connection) {
		throw new GatewayError(
			HTTP_STATUS.SERVICE_UNAVAILABLE,
			`No active API key for ${providerName}.`,
			'no_healthy_target'
		);
	}
	const apiKey = connectionApiKey(connection);

	const deadline = abortWithTimeout(signal, REQUEST_TIMEOUT_MS);
	let upstream: Response;
	let bufferedText: string | null = null;
	try {
		upstream = await fetch(`${target.provider.baseUrl}/chat/completions`, {
			method: 'POST',
			headers: {
				...authHeaders({ apiKey, extraHeaders: def?.extraHeaders }),
				'Content-Type': 'application/json'
			},
			body: JSON.stringify(body),
			signal: deadline.signal
		});
		if (!stream || !upstream.body || !upstream.ok) {
			bufferedText = await upstream.text();
		}
		deadline.done();
	} catch (err) {
		deadline.done();
		const timedOut = isTimeout(err);
		const clientAborted = Boolean(signal?.aborted) && !timedOut;
		if (clientAborted) {
			logResult({
				opts,
				connectionId: connection.id,
				status: null,
				latencyMs: Date.now() - startedAt,
				error: 'Client aborted request',
				stripped: filtered.stripped,
				kept: filtered.kept
			});
			throw new GatewayError(
				HTTP_STATUS.CLIENT_CLOSED_REQUEST,
				'Request cancelled by client.',
				'request_cancelled'
			);
		}
		const message = timedOut
			? REQUEST_TIMEOUT_MS > 0
				? `did not respond within ${REQUEST_TIMEOUT_MS}ms`
				: 'upstream request timed out'
			: (err as Error).message;
		recordModelHealth(target.provider.id, target.modelId, { health: 'dead' });
		if (!opts.probe) {
			recordUpstreamOutcome({ provider: target.provider, modelId: target.modelId, status: null });
		}
		logResult({
			opts,
			connectionId: connection.id,
			status: null,
			latencyMs: Date.now() - startedAt,
			error: message,
			stripped: filtered.stripped,
			kept: filtered.kept
		});
		throw new GatewayError(
			HTTP_STATUS.BAD_GATEWAY,
			`Upstream request to ${providerName} failed: ${message}`,
			'upstream_error'
		);
	}

	if (shouldRecordModelHealth(upstream.status, opts.probe)) {
		recordModelHealth(target.provider.id, target.modelId, {
			health: statusToHealth(upstream.status),
			latencyMs: Date.now() - startedAt
		});
	}
	if (!opts.probe) {
		recordUpstreamOutcome({
			provider: target.provider,
			modelId: target.modelId,
			status: upstream.status
		});
		recordConnectionOutcome(
			connection.id,
			upstream.status,
			parseRetryAfter(upstream.headers.get('retry-after')),
			upstream.ok ? null : bufferedText
		);
	}

	if (bufferedText !== null) {
		const text = bufferedText;
		let usage: Usage | undefined;
		try {
			usage = (JSON.parse(text) as { usage?: Usage }).usage;
		} catch {
			usage = undefined;
		}
		logResult({
			opts,
			connectionId: connection.id,
			status: upstream.status,
			latencyMs: Date.now() - startedAt,
			usage,
			error: upstream.ok ? null : truncate(text),
			stripped: filtered.stripped,
			kept: filtered.kept
		});
		const headers: Record<string, string> = {
			'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
			'X-Gateway-Decision': decisionHeader(target, Date.now() - startedAt, opts.decision)
		};
		if (opts.requestId) {
			headers['X-Request-Id'] = opts.requestId;
		}
		if (!upstream.ok) {
			headers[ERROR_SOURCE_HEADER] = 'upstream';
		}
		return new Response(text, { status: upstream.status, headers });
	}

	return streamResponse(upstream, opts, startedAt, filtered.stripped, filtered.kept, connection.id);
}

function decisionHeader(
	target: ResolvedTarget,
	upstreamMs: number,
	decision?: DecisionMeta
): string {
	const clean = (s: string) => String(s).replace(/[^\w.@/:-]/g, '');
	const strategy = clean(decision?.strategy ?? 'direct');
	const attempt = decision?.attempt ?? 1;
	return `provider=${clean(target.provider.slug)}; model=${clean(target.modelId)}; strategy=${strategy}; attempt=${attempt}; upstream_ms=${upstreamMs}`;
}

function streamResponse(
	upstream: Response,
	opts: ForwardOptions,
	startedAt: number,
	stripped: string[],
	kept: string[],
	connectionId: string
): Response {
	const decoder = new TextDecoder();
	const reader = upstream.body!.getReader();
	let firstTokenAt: number | null = null;
	let usage: Usage | undefined;
	let pendingLine = '';
	let logged = false;

	const inspectLine = (line: string) => {
		const parsed = extractUsageFromLine(line);
		if (parsed) {
			usage = parsed;
		}
	};

	const finishLog = (error?: string | null) => {
		if (logged) {
			return;
		}
		logged = true;
		pendingLine += decoder.decode();
		if (pendingLine) {
			inspectLine(pendingLine);
		}
		logResult({
			opts,
			connectionId,
			status: upstream.status,
			latencyMs: Date.now() - startedAt,
			ttftMs: firstTokenAt ? firstTokenAt - startedAt : undefined,
			usage,
			error: error ?? null,
			stripped,
			kept
		});
	};

	const body = new ReadableStream<Uint8Array>({
		async pull(controller) {
			try {
				const { done, value } = await reader.read();
				if (done) {
					finishLog();
					controller.close();
					return;
				}
				if (firstTokenAt === null) {
					firstTokenAt = Date.now();
				}
				const text = pendingLine + decoder.decode(value, { stream: true });
				const lines = text.split('\n');
				pendingLine = lines.pop() ?? '';
				for (const line of lines) {
					inspectLine(line);
				}
				controller.enqueue(value);
			} catch (err) {
				finishLog((err as Error)?.message ?? 'Upstream stream error');
				controller.error(err);
			}
		},
		async cancel(reason) {
			finishLog('Stream cancelled');
			try {
				await reader.cancel(reason);
			} catch (err) {
				console.warn('[proxy] stream reader cancel failed:', err);
			}
		}
	});

	const streamHeaders: Record<string, string> = {
		'Content-Type': 'text/event-stream; charset=utf-8',
		'Cache-Control': 'no-cache, no-transform',
		Connection: 'keep-alive',
		'X-Gateway-Decision': decisionHeader(opts.target, Date.now() - startedAt, opts.decision)
	};
	if (opts.requestId) {
		streamHeaders['X-Request-Id'] = opts.requestId;
	}

	return new Response(body, {
		status: upstream.status,
		headers: streamHeaders
	});
}

function extractUsageFromLine(rawLine: string): Usage | undefined {
	const line = rawLine.trim();
	if (!line.startsWith('data:')) {
		return undefined;
	}
	const payload = line.slice(5).trim();
	if (payload === '[DONE]' || !payload.startsWith('{')) {
		return undefined;
	}
	try {
		const obj = JSON.parse(payload) as { usage?: Usage };
		if (obj.usage && totalTokensOf(obj.usage) !== null) {
			return obj.usage;
		}
		return undefined;
	} catch {
		return undefined;
	}
}

function logResult(args: {
	opts: ForwardOptions;
	connectionId: string;
	status: number | null;
	latencyMs: number;
	ttftMs?: number;
	usage?: Usage;
	error?: string | null;
	stripped?: string[];
	kept?: string[];
}): void {
	const { opts, connectionId, status, latencyMs, ttftMs, usage, error, stripped, kept } = args;
	const totalTokens = totalTokensOf(usage);
	if (!opts.key.internal && opts.key.id && totalTokens) {
		recordTokens(opts.key.id, totalTokens);
	}
	insertRequestLog({
		virtualKeyId: opts.key.internal ? null : opts.key.id,
		providerId: opts.target.provider.id,
		connectionId,
		sessionId: opts.sessionId ?? null,
		requestId: opts.requestId ?? null,
		model: opts.target.ref,
		endpoint: opts.endpoint,
		statusCode: status ?? null,
		ok: status !== null && status >= HTTP_STATUS.OK && status < HTTP_STATUS.MULTIPLE_CHOICES,
		stream: opts.body.stream === true,
		latencyMs,
		ttftMs: ttftMs ?? null,
		promptTokens: usage?.prompt_tokens ?? null,
		completionTokens: usage?.completion_tokens ?? null,
		totalTokens,
		error: error ?? null,
		strippedFields: stripped?.length ? stripped : null,
		keptFields: kept?.length ? kept : null
	});
}

function truncate(s: string, n = 500): string {
	return s.length > n ? s.slice(0, n) + '…' : s;
}
