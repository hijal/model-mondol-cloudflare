import type { VirtualKeyContext } from '$lib/server/auth/virtual-keys';
import { getProvider } from '$lib/server/providers/service';
import type { Provider } from '$lib/server/db/schema';
import { HTTP_STATUS } from '$lib/http-status';

export class GatewayError extends Error {
	constructor(
		public status: number,
		message: string,
		public type = 'invalid_request_error'
	) {
		super(message);
	}
}

export const ERROR_SOURCE_HEADER = 'X-Gateway-Error-Source';

export function errorSourceForType(type: string | undefined): 'gateway' | 'upstream' {
	return type === 'upstream_error' || type === 'no_healthy_target' ? 'upstream' : 'gateway';
}

export function gatewayErrorResponse(err: unknown): Response {
	if (err instanceof GatewayError) {
		return new Response(
			JSON.stringify({ error: { message: err.message, type: err.type, code: null } }),
			{
				status: err.status,
				headers: {
					'Content-Type': 'application/json',
					[ERROR_SOURCE_HEADER]: errorSourceForType(err.type)
				}
			}
		);
	}
	console.error('[gateway] unexpected error:', err);
	return new Response(
		JSON.stringify({ error: { message: 'Internal gateway error.', type: 'server_error' } }),
		{
			status: HTTP_STATUS.INTERNAL_SERVER_ERROR,
			headers: { 'Content-Type': 'application/json', [ERROR_SOURCE_HEADER]: 'gateway' }
		}
	);
}

export interface ResolvedTarget {
	provider: Provider;
	modelId: string;
	ref: string;
	connectionId?: string | null;
}

export function resolveTarget(model: unknown, key: VirtualKeyContext): ResolvedTarget {
	if (typeof model !== 'string' || !model.trim()) {
		throw new GatewayError(HTTP_STATUS.BAD_REQUEST, 'Request is missing the "model" field.');
	}
	const slash = model.indexOf('/');
	if (slash === -1) {
		throw new GatewayError(
			HTTP_STATUS.BAD_REQUEST,
			`Model "${model}" must be namespaced as "<provider>/<model>", e.g. "openrouter/openai/gpt-4.1-nano".`
		);
	}

	const slug = model.slice(0, slash);
	const modelId = model.slice(slash + 1);

	if (key.allowedProviders && !key.allowedProviders.includes(slug)) {
		throw new GatewayError(
			HTTP_STATUS.FORBIDDEN,
			`This API key is not allowed to use provider "${slug}".`,
			'permission_error'
		);
	}

	if (key.allowedModels && !key.allowedModels.includes(model)) {
		throw new GatewayError(
			HTTP_STATUS.FORBIDDEN,
			`This API key is not allowed to use model "${model}".`,
			'permission_error'
		);
	}

	const provider = getProvider(slug);
	if (!provider) {
		throw new GatewayError(
			HTTP_STATUS.NOT_FOUND,
			`Provider "${slug}" is not connected to this gateway.`
		);
	}

	return { provider, modelId, ref: model };
}
