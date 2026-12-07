import { forwardChatCompletion, type ForwardOptions } from '$lib/server/gateway/proxy';
import { GatewayError, gatewayErrorResponse } from '$lib/server/gateway/resolve';
import { withRequestId } from '$lib/server/gateway/request-id';
import { classifyStatus } from './failover';

const DIRECT_MAX_ATTEMPTS = 2;
const DIRECT_RETRY_BACKOFF_MS = 250;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((res) => {
		const t = setTimeout(res, ms);
		signal?.addEventListener(
			'abort',
			() => {
				clearTimeout(t);
				res();
			},
			{ once: true }
		);
	});
}

export async function forwardDirectWithRetry(input: ForwardOptions): Promise<Response> {
	let last: Response | null = null;

	for (let attempt = 1; attempt <= DIRECT_MAX_ATTEMPTS; attempt++) {
		if (attempt > 1 && input.signal?.aborted) {
			break;
		}
		const decision = attempt > 1 ? { strategy: 'retry', attempt } : input.decision;

		let res: Response;
		try {
			res = await forwardChatCompletion({ ...input, decision });
		} catch (err) {
			if (err instanceof GatewayError && err.type === 'no_healthy_target' && last) {
				return last;
			}
			if (err instanceof GatewayError && err.type === 'upstream_error') {
				const errRes = gatewayErrorResponse(err);
				last = input.requestId ? withRequestId(errRes, input.requestId) : errRes;
				if (attempt < DIRECT_MAX_ATTEMPTS && !input.signal?.aborted) {
					await sleep(DIRECT_RETRY_BACKOFF_MS, input.signal);
					if (input.signal?.aborted) {
						return last;
					}
					continue;
				}
				return last;
			}
			throw err;
		}

		if (res.ok || classifyStatus(res.status) === 'permanent') {
			return res;
		}
		last = res;
		if (attempt < DIRECT_MAX_ATTEMPTS && !input.signal?.aborted) {
			await sleep(DIRECT_RETRY_BACKOFF_MS, input.signal);
			if (input.signal?.aborted) {
				return last;
			}
		}
	}

	return last as Response;
}
