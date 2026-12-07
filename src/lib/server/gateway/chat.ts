import type { VirtualKeyContext } from '$lib/server/auth/virtual-keys';
import { isComboRef, resolveCombo } from '$lib/server/routing/combo';
import { forwardWithFailover } from '$lib/server/routing/failover';
import { expandAlias } from '$lib/server/models/aliases';
import { checkRate, recordRequest, type QuotaResult } from '$lib/server/quota/service';
import { requestIdOf, withRequestId } from './request-id';
import { forwardChatCompletion } from './proxy';
import { forwardDirectWithRetry } from '$lib/server/routing/retry';
import {
	ERROR_SOURCE_HEADER,
	GatewayError,
	gatewayErrorResponse as errorResponse,
	resolveTarget
} from './resolve';
import { HTTP_STATUS } from '$lib/http-status';

const ENDPOINT = '/v1/chat/completions';

function sessionIdOf(request: Request): string | null {
	const raw =
		request.headers.get('x-session-id') ||
		request.headers.get('x-deepseek-harness-session-id') ||
		'';
	const clean = raw.replace(/[^\w.:@-]/g, '').slice(0, 128);
	return clean || null;
}

function quotaResponse(result: Extract<QuotaResult, { ok: false }>): Response {
	const { block } = result;
	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		[ERROR_SOURCE_HEADER]: 'gateway'
	};
	if (block.retryAfterSeconds) {
		headers['Retry-After'] = String(block.retryAfterSeconds);
	}
	return new Response(
		JSON.stringify({ error: { message: block.message, type: block.type, code: block.code } }),
		{ status: HTTP_STATUS.TOO_MANY_REQUESTS, headers }
	);
}

export async function handleChatCompletions(
	request: Request,
	key: VirtualKeyContext
): Promise<Response> {
	const requestId = requestIdOf(request);
	let raw: unknown;
	try {
		raw = await request.json();
	} catch {
		return withRequestId(
			errorResponse(new GatewayError(HTTP_STATUS.BAD_REQUEST, 'Request body must be valid JSON.')),
			requestId
		);
	}
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return withRequestId(
			errorResponse(
				new GatewayError(HTTP_STATUS.BAD_REQUEST, 'Request body must be a JSON object.')
			),
			requestId
		);
	}
	const body = raw as Record<string, unknown>;

	const rate = checkRate(key);
	if (!rate.ok) {
		return withRequestId(quotaResponse(rate), requestId);
	}

	try {
		const sessionId = sessionIdOf(request);
		body.model = expandAlias(body.model);

		if (key.id) {
			recordRequest(key.id);
		}

		if (typeof body.model === 'string' && isComboRef(body.model)) {
			const plan = resolveCombo(body.model, key);
			return await forwardWithFailover(
				{
					body,
					key,
					signal: request.signal,
					endpoint: ENDPOINT,
					sessionId,
					requestId
				},
				plan
			);
		}

		const target = resolveTarget(body.model, key);
		const forwardInput = {
			target,
			body,
			key,
			signal: request.signal,
			endpoint: ENDPOINT,
			sessionId,
			requestId
		};
		return body.stream === true
			? await forwardChatCompletion(forwardInput)
			: await forwardDirectWithRetry(forwardInput);
	} catch (err) {
		return withRequestId(errorResponse(err), requestId);
	}
}
