import { json, type RequestHandler } from '@sveltejs/kit';
import { anthropicToOpenai } from '$lib/server/gateway/messages';
import { expandAlias } from '$lib/server/models/aliases';
import { checkRate, recordRequest } from '$lib/server/quota/service';
import { GatewayError, resolveTarget } from '$lib/server/gateway/resolve';
import { isComboRef, resolveCombo } from '$lib/server/routing/combo';
import { anthropicError } from '$lib/server/gateway/anthropic';
import { HTTP_STATUS } from '$lib/http-status';

function estimatePromptTokens(messages: unknown, tools?: unknown): number {
	let chars = 0;
	let overhead = 0;
	if (Array.isArray(messages)) {
		for (const raw of messages) {
			overhead += 4;
			const m = raw as {
				role?: unknown;
				content?: unknown;
				tool_calls?: unknown;
				tool_call_id?: unknown;
			} | null;
			if (typeof m?.role === 'string') {
				chars += m.role.length;
			}
			if (typeof m?.content === 'string') {
				chars += m.content.length;
			} else if (m?.content != null) {
				chars += JSON.stringify(m.content).length;
			}
			if (m?.tool_calls != null) {
				chars += JSON.stringify(m.tool_calls).length;
			}
			if (typeof m?.tool_call_id === 'string') {
				chars += m.tool_call_id.length;
			}
		}
	}
	if (tools != null) {
		chars += JSON.stringify(tools).length;
	}
	return overhead + Math.ceil(chars / 4);
}

export const POST: RequestHandler = async ({ request, locals }) => {
	const key = locals.virtualKey;
	if (key) {
		const rate = checkRate(key);
		if (!rate.ok) {
			const headers: Record<string, string> = {};
			if (rate.block.retryAfterSeconds) {
				headers['Retry-After'] = String(rate.block.retryAfterSeconds);
			}
			return anthropicError(
				HTTP_STATUS.TOO_MANY_REQUESTS,
				rate.block.type,
				rate.block.message,
				headers
			);
		}
	}

	let raw: unknown;
	try {
		raw = await request.json();
	} catch {
		return anthropicError(
			HTTP_STATUS.BAD_REQUEST,
			'invalid_request_error',
			'Request body must be valid JSON.'
		);
	}
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return anthropicError(
			HTTP_STATUS.BAD_REQUEST,
			'invalid_request_error',
			'Request body must be a JSON object.'
		);
	}

	const body = raw as Record<string, unknown>;
	body.model = expandAlias(body.model);

	if (key && body.model !== undefined) {
		try {
			if (typeof body.model === 'string' && isComboRef(body.model)) {
				resolveCombo(body.model, key);
			} else {
				resolveTarget(body.model, key);
			}
		} catch (err) {
			if (err instanceof GatewayError) {
				return anthropicError(err.status, err.type, err.message);
			}
			throw err;
		}
	}

	if (key?.id) {
		recordRequest(key.id);
	}

	const oai = anthropicToOpenai(body) as { messages?: unknown; tools?: unknown };
	return json(
		{ input_tokens: estimatePromptTokens(oai.messages, oai.tools) },
		{ headers: { 'X-Gateway-Estimate': 'true' } }
	);
};
