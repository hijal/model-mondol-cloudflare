import type { VirtualKeyContext } from '$lib/server/auth/virtual-keys';
import { ERROR_SOURCE_HEADER, errorSourceForType, GatewayError } from '$lib/server/gateway/resolve';
import { withRequestId } from '$lib/server/gateway/request-id';
import { forwardChatCompletion } from '$lib/server/gateway/proxy';
import type { ComboPlan } from './combo';
import { HTTP_STATUS } from '$lib/http-status';

export type FailureClass = 'transient' | 'permanent';

const PERMANENT_STATUS = new Set<number>([
	HTTP_STATUS.BAD_REQUEST,
	HTTP_STATUS.UNAUTHORIZED,
	HTTP_STATUS.FORBIDDEN,
	HTTP_STATUS.NOT_FOUND,
	HTTP_STATUS.UNPROCESSABLE_ENTITY
]);

export function classifyStatus(status: number): FailureClass {
	if (status >= HTTP_STATUS.OK && status < HTTP_STATUS.MULTIPLE_CHOICES) {
		return 'transient';
	}
	if (PERMANENT_STATUS.has(status)) {
		return 'permanent';
	}
	return 'transient';
}

const MAX_ATTEMPTS = 3;

export interface FailoverInput {
	body: Record<string, unknown>;
	key: VirtualKeyContext;
	signal?: AbortSignal;
	endpoint: string;
	sessionId?: string | null;
	requestId?: string | null;
}

export async function forwardWithFailover(
	input: FailoverInput,
	plan: ComboPlan
): Promise<Response> {
	const attempts = Math.min(plan.targets.length, MAX_ATTEMPTS);
	let last: Response | null = null;

	for (let i = 0; i < attempts; i++) {
		if (input.signal?.aborted) {
			break;
		}
		const target = plan.targets[i];
		const decision = { strategy: plan.strategy, attempt: i + 1 };

		let res: Response;
		try {
			res = await forwardChatCompletion({ ...input, target, decision });
		} catch (err) {
			if (
				err instanceof GatewayError &&
				(err.type === 'upstream_error' || err.type === 'no_healthy_target')
			) {
				if (err.type === 'upstream_error' || !last) {
					last = jsonError(err.status, err.message, err.type, input.requestId);
				}
				continue;
			}
			throw err;
		}

		if (res.ok) {
			return res;
		}
		if (classifyStatus(res.status) === 'permanent') {
			return res;
		}
		last = res;
	}

	return (
		last ??
		jsonError(
			HTTP_STATUS.BAD_GATEWAY,
			`Combo "${plan.name}" exhausted every target.`,
			'upstream_error',
			input.requestId
		)
	);
}

function jsonError(
	status: number,
	message: string,
	type: string,
	requestId?: string | null
): Response {
	const res = new Response(JSON.stringify({ error: { message, type, code: null } }), {
		status,
		headers: { 'Content-Type': 'application/json', [ERROR_SOURCE_HEADER]: errorSourceForType(type) }
	});
	return requestId ? withRequestId(res, requestId) : res;
}
