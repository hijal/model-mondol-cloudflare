import type { ModelCapabilities, ModelModalities } from '$lib/server/db/schema';
import { getProviderDef } from './registry';
import { HTTP_STATUS } from '$lib/http-status';

export interface UpstreamModel {
	id: string;
	displayName: string;
	contextLength?: number;
	maxOutput?: number;
	modalities?: ModelModalities;
	capabilities?: ModelCapabilities;
	isFree?: boolean;
	raw: unknown;
}

export interface UpstreamEndpoint {
	baseUrl: string;
	apiKey: string;
	extraHeaders?: Record<string, string>;
}

export function authHeaders(
	ep: Pick<UpstreamEndpoint, 'apiKey' | 'extraHeaders'>
): Record<string, string> {
	return {
		Authorization: `Bearer ${ep.apiKey}`,
		...(ep.extraHeaders ?? {})
	};
}

export class UpstreamHttpError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}

export async function validateEndpoint(
	ep: UpstreamEndpoint,
	name: string
): Promise<{ ok: true } | { ok: false; error: string }> {
	try {
		const res = await fetch(`${ep.baseUrl}/models`, {
			headers: authHeaders(ep),
			signal: AbortSignal.timeout(15_000)
		});
		await res.body?.cancel().catch(() => {});
		if (res.ok) {
			return { ok: true };
		}
		if (res.status === HTTP_STATUS.UNAUTHORIZED || res.status === HTTP_STATUS.FORBIDDEN) {
			return { ok: false, error: 'The provider rejected this API key (401/403).' };
		}
		return { ok: false, error: `Provider returned HTTP ${res.status} while validating.` };
	} catch (err) {
		return { ok: false, error: `Could not reach ${name}: ${(err as Error).message}` };
	}
}

export async function validateKey(
	slug: string,
	apiKey: string
): Promise<{ ok: true } | { ok: false; error: string }> {
	const def = getProviderDef(slug);
	if (!def) {
		return { ok: false, error: `Unknown provider "${slug}"` };
	}
	return validateEndpoint(
		{ baseUrl: def.baseUrl, apiKey, extraHeaders: def.extraHeaders },
		def.name
	);
}

export async function fetchModels(ep: UpstreamEndpoint): Promise<UpstreamModel[]> {
	const res = await fetch(`${ep.baseUrl}/models`, {
		headers: authHeaders(ep),
		signal: AbortSignal.timeout(30_000)
	});
	if (!res.ok) {
		await res.body?.cancel().catch(() => {});
		throw new UpstreamHttpError(res.status, `GET ${ep.baseUrl}/models returned HTTP ${res.status}`);
	}
	const body = (await res.json()) as { data?: unknown } | unknown[] | null;
	const list = Array.isArray(body)
		? body
		: body && typeof body === 'object' && Array.isArray(body.data)
			? body.data
			: [];

	return list
		.map((m) =>
			m && typeof m === 'object' && !Array.isArray(m)
				? normaliseModel(m as Record<string, unknown>)
				: null
		)
		.filter((m): m is UpstreamModel => m !== null);
}

function parsePrice(v: unknown): number | null {
	if (typeof v === 'number') {
		return Number.isFinite(v) && v >= 0 ? v : null;
	}
	if (typeof v === 'string' && v.trim() !== '') {
		const n = Number(v);
		return Number.isFinite(n) && n >= 0 ? n : null;
	}
	return null;
}

function normaliseModel(m: Record<string, unknown>): UpstreamModel | null {
	const rawId = m.id ?? m.name;
	const id = typeof rawId === 'string' ? rawId : undefined;
	if (!id) {
		return null;
	}
	const top = m.top_provider as Record<string, unknown> | undefined;
	const arch = m.architecture as Record<string, unknown> | undefined;
	const pricing = m.pricing as Record<string, unknown> | undefined;
	const params = Array.isArray(m.supported_parameters) ? (m.supported_parameters as string[]) : [];

	let modalities: ModelModalities | undefined;
	if (arch && (Array.isArray(arch.input_modalities) || Array.isArray(arch.output_modalities))) {
		modalities = {
			input: Array.isArray(arch.input_modalities) ? (arch.input_modalities as string[]) : ['text'],
			output: Array.isArray(arch.output_modalities)
				? (arch.output_modalities as string[])
				: ['text']
		};
	}

	const caps: ModelCapabilities = {};
	if (modalities?.input.includes('image')) {
		caps.vision = true;
	}
	if (params.includes('tools')) {
		caps.toolCall = true;
	}
	if (params.includes('reasoning') || params.includes('include_reasoning')) {
		caps.reasoning = true;
	}
	if (params.includes('response_format') || params.includes('structured_outputs')) {
		caps.jsonMode = true;
	}

	let isFree: boolean | undefined;
	if (pricing && typeof pricing === 'object') {
		const p = parsePrice(pricing.prompt);
		const c = parsePrice(pricing.completion);
		if (p !== null && c !== null) {
			isFree = p === 0 && c === 0;
		}
	}

	return {
		id,
		displayName: (typeof m.name === 'string' && m.name) || id,
		contextLength: pickNumber(
			m.context_length,
			m.context_window,
			m.max_context_length,
			top?.context_length
		),
		maxOutput: pickNumber(m.max_completion_tokens, m.max_output_tokens, top?.max_completion_tokens),
		modalities,
		capabilities: Object.keys(caps).length ? caps : undefined,
		isFree,
		raw: m
	};
}

function pickNumber(...values: unknown[]): number | undefined {
	for (const v of values) {
		if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
			return v;
		}
	}
	return undefined;
}
