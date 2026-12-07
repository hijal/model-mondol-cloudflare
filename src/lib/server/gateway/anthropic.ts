import type { VirtualKeyContext } from '$lib/server/auth/virtual-keys';
import { expandAlias } from '$lib/server/models/aliases';
import { anthropicToOpenai, openaiToAnthropic, translateStream } from './messages';
import { handleChatCompletions } from './chat';
import { ERROR_SOURCE_HEADER } from './resolve';
import { requestIdOf } from './request-id';
import { HTTP_STATUS } from '$lib/http-status';

const FORWARD_HEADERS = [
	'authorization',
	'x-session-id',
	'x-deepseek-harness-session-id',
	'x-request-purpose',
	'x-deepseek-harness-compact',
	'x-deepseek-harness-title',
	'x-request-id',
	'x-correlation-id'
];

export function anthropicError(
	status: number,
	type: string,
	message: string,
	extra?: Record<string, string>
): Response {
	return new Response(JSON.stringify({ type: 'error', error: { type, message } }), {
		status,
		headers: {
			'content-type': 'application/json',
			[ERROR_SOURCE_HEADER]: 'gateway',
			...extra
		}
	});
}

export async function handleMessages(request: Request, key: VirtualKeyContext): Promise<Response> {
	const reqId = requestIdOf(request);
	let raw: unknown;
	try {
		raw = await request.json();
	} catch {
		return anthropicError(
			HTTP_STATUS.BAD_REQUEST,
			'invalid_request_error',
			'Request body must be valid JSON.',
			{
				'x-request-id': reqId
			}
		);
	}
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return anthropicError(
			HTTP_STATUS.BAD_REQUEST,
			'invalid_request_error',
			'Request body must be a JSON object.',
			{
				'x-request-id': reqId
			}
		);
	}
	const body = raw as Record<string, unknown>;

	body.model = expandAlias(body.model);
	const model = body.model;
	const stream = body.stream === true;
	const oaiBody = anthropicToOpenai(body);

	const upstreamHeaders = new Headers({ 'content-type': 'application/json' });
	for (const h of FORWARD_HEADERS) {
		const v = request.headers.get(h);
		if (v) {
			upstreamHeaders.set(h, v);
		}
	}
	if (!upstreamHeaders.has('x-request-id')) {
		upstreamHeaders.set('x-request-id', reqId);
	}

	const oaiRes = await handleChatCompletions(
		new Request('http://gateway/v1/chat/completions', {
			method: 'POST',
			headers: upstreamHeaders,
			body: JSON.stringify(oaiBody),
			signal: request.signal
		}),
		key
	);

	const decision = oaiRes.headers.get('x-gateway-decision');
	const requestId = oaiRes.headers.get('x-request-id') ?? reqId;
	const errorSource = oaiRes.headers.get('x-gateway-error-source');
	const retryAfter = oaiRes.headers.get('retry-after');

	if (!oaiRes.ok) {
		const text = await oaiRes.text();
		let parsed: { error?: { message?: string; type?: string } };
		try {
			parsed = JSON.parse(text);
		} catch {
			parsed = {};
		}
		const errHeaders = new Headers({ 'content-type': 'application/json' });
		if (requestId) {
			errHeaders.set('x-request-id', requestId);
		}
		if (errorSource) {
			errHeaders.set('x-gateway-error-source', errorSource);
		}
		if (decision) {
			errHeaders.set('x-gateway-decision', decision);
		}
		if (retryAfter) {
			errHeaders.set('retry-after', retryAfter);
		}
		return new Response(
			JSON.stringify({
				type: 'error',
				error: {
					type: parsed.error?.type ?? 'api_error',
					message: parsed.error?.message ?? text
				}
			}),
			{ status: oaiRes.status, headers: errHeaders }
		);
	}
	const carry = (h: Headers) => {
		if (decision) {
			h.set('x-gateway-decision', decision);
		}
		if (requestId) {
			h.set('x-request-id', requestId);
		}
	};

	if (stream && oaiRes.body) {
		const out = new Headers({
			'content-type': 'text/event-stream; charset=utf-8',
			'cache-control': 'no-cache, no-transform',
			connection: 'keep-alive'
		});
		carry(out);
		return new Response(oaiRes.body.pipeThrough(translateStream(model)), {
			status: HTTP_STATUS.OK,
			headers: out
		});
	}

	const rawText = await oaiRes.text();
	let oaiJson: Record<string, unknown>;
	try {
		const parsed = JSON.parse(rawText);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			throw new Error('non-object');
		}
		oaiJson = parsed as Record<string, unknown>;
	} catch {
		return anthropicError(HTTP_STATUS.BAD_GATEWAY, 'api_error', 'Upstream returned invalid JSON.', {
			'x-request-id': requestId,
			[ERROR_SOURCE_HEADER]: 'upstream'
		});
	}
	const out = new Headers({ 'content-type': 'application/json' });
	carry(out);
	return new Response(JSON.stringify(openaiToAnthropic(oaiJson, model)), {
		status: HTTP_STATUS.OK,
		headers: out
	});
}
