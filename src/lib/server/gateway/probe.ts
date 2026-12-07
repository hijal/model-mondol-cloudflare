import { INTERNAL_CONTEXT } from '$lib/server/auth/virtual-keys';
import { listModels } from '$lib/server/models/service';
import { GatewayError, resolveTarget } from './resolve';
import { forwardChatCompletion } from './proxy';
import { HTTP_STATUS } from '$lib/http-status';

export interface ProbeResult {
	ref: string;
	health: 'alive' | 'rate_limited' | 'dead';
	latencyMs: number | null;
	error?: string;
}

export async function probeModel(ref: string): Promise<ProbeResult> {
	const startedAt = Date.now();
	try {
		const target = resolveTarget(ref, INTERNAL_CONTEXT);
		const res = await forwardChatCompletion({
			target,
			key: INTERNAL_CONTEXT,
			endpoint: '/probe',
			body: {
				model: ref,
				max_tokens: 1,
				stream: false,
				messages: [{ role: 'user', content: 'ping' }]
			},
			signal: AbortSignal.timeout(30_000),
			probe: true
		});
		const latencyMs = Date.now() - startedAt;
		if (res.ok) {
			return { ref, health: 'alive', latencyMs };
		}
		if (res.status === HTTP_STATUS.TOO_MANY_REQUESTS) {
			return { ref, health: 'rate_limited', latencyMs };
		}
		return { ref, health: 'dead', latencyMs, error: `HTTP ${res.status}` };
	} catch (err) {
		const latencyMs = Date.now() - startedAt;
		if (err instanceof GatewayError) {
			return { ref, health: 'dead', latencyMs, error: err.message };
		}
		return { ref, health: 'dead', latencyMs, error: (err as Error).message };
	}
}

export interface BulkProbeSummary {
	tested: number;
	alive: number;
	rate_limited: number;
	dead: number;
}

async function probeRefs(
	refs: string[],
	opts: { concurrency?: number } = {}
): Promise<BulkProbeSummary> {
	const concurrency = opts.concurrency ?? 5;
	const summary: BulkProbeSummary = { tested: 0, alive: 0, rate_limited: 0, dead: 0 };
	const queue = [...refs];

	async function worker() {
		for (let ref = queue.shift(); ref; ref = queue.shift()) {
			const result = await probeModel(ref);
			summary.tested++;
			summary[result.health]++;
		}
	}

	await Promise.all(Array.from({ length: concurrency }, worker));
	return summary;
}

export async function probeModels(
	scope: 'untested' | 'all' | 'free',
	opts: { concurrency?: number; limit?: number; providerSlug?: string; freeOnly?: boolean } = {}
): Promise<BulkProbeSummary> {
	let candidates = listModels({
		providerSlug: opts.providerSlug || undefined,
		freeOnly: opts.freeOnly || scope === 'free'
	});
	if (scope === 'untested') {
		candidates = candidates.filter((m) => m.health === 'untested');
	}
	candidates = candidates.slice(0, opts.limit ?? 150);

	return probeRefs(
		candidates.map((m) => m.ref),
		{ concurrency: opts.concurrency }
	);
}
