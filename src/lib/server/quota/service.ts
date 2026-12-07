import type { VirtualKeyContext } from '$lib/server/auth/virtual-keys';

const RATE_WINDOW_MS = 60_000;

export interface QuotaBlock {
	code: 'rpm' | 'tpm';
	type: 'rate_limit_exceeded';
	message: string;
	retryAfterSeconds?: number;
}

export type QuotaResult = { ok: true } | { ok: false; block: QuotaBlock };

interface TokenEntry {
	at: number;
	tokens: number;
}

const reqWindows = new Map<string, number[]>();
const tokWindows = new Map<string, TokenEntry[]>();

function activeRequests(keyId: string): number[] {
	const cutoff = Date.now() - RATE_WINDOW_MS;
	const kept = (reqWindows.get(keyId) ?? []).filter((at) => at >= cutoff);
	reqWindows.set(keyId, kept);
	return kept;
}

function activeTokens(keyId: string): TokenEntry[] {
	const cutoff = Date.now() - RATE_WINDOW_MS;
	const kept = (tokWindows.get(keyId) ?? []).filter((e) => e.at >= cutoff);
	tokWindows.set(keyId, kept);
	return kept;
}

function retryAfterFrom(timestamps: number[]): number {
	const oldest = timestamps.length ? Math.min(...timestamps) : Date.now();
	return Math.max(1, Math.ceil((oldest + RATE_WINDOW_MS - Date.now()) / 1000));
}

export function checkRate(key: VirtualKeyContext): QuotaResult {
	if (key.internal || !key.id) {
		return { ok: true };
	}
	const { rpm, tpm } = key.limits;
	if (rpm == null && tpm == null) {
		return { ok: true };
	}

	if (rpm != null) {
		const reqs = activeRequests(key.id);
		if (reqs.length >= rpm) {
			return {
				ok: false,
				block: {
					code: 'rpm',
					type: 'rate_limit_exceeded',
					message: `Rate limit: ${rpm} requests/min for this key.`,
					retryAfterSeconds: retryAfterFrom(reqs)
				}
			};
		}
	}
	if (tpm != null) {
		const toks = activeTokens(key.id);
		const tokens = toks.reduce((a, e) => a + e.tokens, 0);
		if (tokens >= tpm) {
			return {
				ok: false,
				block: {
					code: 'tpm',
					type: 'rate_limit_exceeded',
					message: `Rate limit: ${tpm} tokens/min for this key.`,
					retryAfterSeconds: retryAfterFrom(toks.map((e) => e.at))
				}
			};
		}
	}
	return { ok: true };
}

export function recordRequest(keyId: string): void {
	activeRequests(keyId).push(Date.now());
}

export function recordTokens(keyId: string, tokens: number): void {
	if (tokens <= 0) {
		return;
	}
	activeTokens(keyId).push({ at: Date.now(), tokens });
}

export function resetRateWindows(): void {
	reqWindows.clear();
	tokWindows.clear();
}
