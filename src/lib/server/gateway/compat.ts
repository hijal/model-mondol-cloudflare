export type DeveloperRolePolicy = 'passthrough' | 'system';
export type MaxTokensPolicy = 'passthrough' | 'max_tokens' | 'max_completion_tokens';
export type ToolChoicePolicy = 'passthrough' | 'auto';

export interface CompatProfile {
	developerRole?: DeveloperRolePolicy;
	maxTokensField?: MaxTokensPolicy;
	toolChoice?: ToolChoicePolicy;
	streamOptions?: boolean;
	passthroughFields?: string[];
}

export function mergeCompat(
	base: CompatProfile | undefined,
	override: Partial<CompatProfile> | null | undefined
): CompatProfile | undefined {
	if (!override) {
		return base;
	}
	const merged: CompatProfile = { ...base };
	for (const [k, v] of Object.entries(override)) {
		if (v !== undefined && v !== null) {
			(merged as Record<string, unknown>)[k] = v;
		}
	}
	return merged;
}

export type BodyFieldPolicy = 'strip' | 'pass';

const OPENAI_FIELDS = [
	'audio',
	'frequency_penalty',
	'function_call',
	'functions',
	'logit_bias',
	'logprobs',
	'max_completion_tokens',
	'max_tokens',
	'messages',
	'metadata',
	'modalities',
	'model',
	'n',
	'parallel_tool_calls',
	'prediction',
	'presence_penalty',
	'prompt_cache_key',
	'reasoning_effort',
	'response_format',
	'safety_identifier',
	'seed',
	'service_tier',
	'stop',
	'store',
	'stream',
	'stream_options',
	'temperature',
	'tool_choice',
	'tools',
	'top_logprobs',
	'top_p',
	'user',
	'verbosity',
	'web_search_options'
];

const COMMON_EXTENSIONS = [
	'chat_template_kwargs',
	'guided_choice',
	'guided_json',
	'guided_regex',
	'include_reasoning',
	'min_p',
	'reasoning',
	'repetition_penalty',
	'thinking',
	'top_a',
	'top_k'
];

const KNOWN_FIELDS = new Set([...OPENAI_FIELDS, ...COMMON_EXTENSIONS]);

export interface FilterResult {
	body: Record<string, unknown>;
	stripped: string[];
	kept: string[];
}

export function filterBodyFields(
	body: Record<string, unknown>,
	policy: BodyFieldPolicy,
	passthroughFields: string[] | undefined
): FilterResult {
	const allowed = passthroughFields?.length ? new Set(passthroughFields) : null;
	const unknown = Object.keys(body).filter(
		(k) => !KNOWN_FIELDS.has(k) && !(allowed?.has(k) ?? false)
	);
	if (unknown.length === 0) {
		return { body, stripped: [], kept: [] };
	}
	if (policy === 'pass') {
		return { body, stripped: [], kept: unknown };
	}

	const next: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(body)) {
		if (!unknown.includes(k)) {
			next[k] = v;
		}
	}
	return { body: next, stripped: unknown, kept: [] };
}

const DEFAULT_COMPAT: Required<CompatProfile> = {
	developerRole: 'system',
	maxTokensField: 'max_tokens',
	toolChoice: 'passthrough',
	streamOptions: true,
	passthroughFields: []
};

function resolveCompat(profile: CompatProfile | undefined): Required<CompatProfile> {
	return { ...DEFAULT_COMPAT, ...profile };
}

interface Message {
	role?: unknown;
	[key: string]: unknown;
}

function normaliseMessages(body: Record<string, unknown>, policy: DeveloperRolePolicy): boolean {
	if (policy !== 'system' || !Array.isArray(body.messages)) {
		return false;
	}

	let changed = false;
	const messages = (body.messages as Message[]).map((m) => {
		if (m && typeof m === 'object' && m.role === 'developer') {
			changed = true;
			return { ...m, role: 'system' };
		}
		return m;
	});
	if (changed) {
		body.messages = messages;
	}
	return changed;
}

function normaliseMaxTokens(body: Record<string, unknown>, policy: MaxTokensPolicy): boolean {
	if (policy === 'passthrough') {
		return false;
	}
	const from = policy === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens';
	if (!(from in body) || body[from] === undefined) {
		return false;
	}
	if (body[policy] !== undefined) {
		delete body[from];
		return true;
	}
	body[policy] = body[from];
	delete body[from];
	return true;
}

export interface CompatResult {
	body: Record<string, unknown>;
	applied: string[];
}

export function applyCompat(
	body: Record<string, unknown>,
	profile: CompatProfile | undefined
): CompatResult {
	const compat = resolveCompat(profile);
	const next = { ...body };
	const applied: string[] = [];

	if (normaliseMessages(next, compat.developerRole)) {
		applied.push('developer-role');
	}
	if (normaliseMaxTokens(next, compat.maxTokensField)) {
		applied.push('max-tokens-field');
	}

	if (
		compat.toolChoice === 'auto' &&
		Array.isArray(next.tools) &&
		next.tools.length > 0 &&
		(next.tool_choice === undefined || next.tool_choice === null)
	) {
		next.tool_choice = 'auto';
		applied.push('default-tool-choice');
	}

	if (next.stream === true && compat.streamOptions) {
		const existing =
			next.stream_options &&
			typeof next.stream_options === 'object' &&
			!Array.isArray(next.stream_options)
				? (next.stream_options as Record<string, unknown>)
				: {};
		next.stream_options = { ...existing, include_usage: true };
	} else if (next.stream === true && !compat.streamOptions) {
		delete next.stream_options;
		applied.push('no-stream-options');
	}

	return { body: next, applied };
}
