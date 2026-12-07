import { describe, expect, it } from 'vitest';
import { applyCompat, filterBodyFields, mergeCompat } from './compat';

const PASSTHROUGH = { developerRole: 'passthrough', maxTokensField: 'passthrough' } as const;

describe('developer role', () => {
	it('rewrites developer to system for an ordinary OpenAI-compatible provider', () => {
		const { body, applied } = applyCompat(
			{
				messages: [
					{ role: 'developer', content: 'be terse' },
					{ role: 'user', content: 'hi' }
				]
			},
			undefined
		);
		expect((body.messages as { role: string }[])[0].role).toBe('system');
		expect((body.messages as { role: string }[])[1].role).toBe('user');
		expect(applied).toContain('developer-role');
	});

	it('leaves developer alone for a provider that owns the newer shape', () => {
		const { body, applied } = applyCompat(
			{ messages: [{ role: 'developer', content: 'be terse' }] },
			PASSTHROUGH
		);
		expect((body.messages as { role: string }[])[0].role).toBe('developer');
		expect(applied).not.toContain('developer-role');
	});

	it('tolerates a request with no messages array', () => {
		expect(() => applyCompat({ model: 'x' }, undefined)).not.toThrow();
	});
});

describe('max tokens field', () => {
	it('renames max_completion_tokens to max_tokens by default', () => {
		const { body, applied } = applyCompat({ max_completion_tokens: 256 }, undefined);
		expect(body).toMatchObject({ max_tokens: 256 });
		expect(body).not.toHaveProperty('max_completion_tokens');
		expect(applied).toContain('max-tokens-field');
	});

	it('renames the other way when a provider wants the newer field', () => {
		const { body } = applyCompat({ max_tokens: 256 }, { maxTokensField: 'max_completion_tokens' });
		expect(body).toMatchObject({ max_completion_tokens: 256 });
		expect(body).not.toHaveProperty('max_tokens');
	});

	it('keeps the target field and drops the foreign one when both are sent', () => {
		const { body } = applyCompat({ max_tokens: 10, max_completion_tokens: 999 }, undefined);
		expect(body).toMatchObject({ max_tokens: 10 });
		expect(body).not.toHaveProperty('max_completion_tokens');
	});

	it('does not invent the field when neither is sent', () => {
		const { body } = applyCompat({ model: 'x' }, undefined);
		expect(body).not.toHaveProperty('max_tokens');
	});

	it('passes both through untouched for a passthrough provider', () => {
		const { body } = applyCompat({ max_completion_tokens: 5 }, PASSTHROUGH);
		expect(body).toMatchObject({ max_completion_tokens: 5 });
	});
});

describe('stream options', () => {
	it('asks for usage on a streaming request', () => {
		const { body } = applyCompat({ stream: true }, undefined);
		expect(body.stream_options).toEqual({ include_usage: true });
	});

	it('keeps a caller-supplied stream_options alongside include_usage and prevents disabling it', () => {
		const { body } = applyCompat({ stream: true, stream_options: { foo: 1 } }, undefined);
		expect(body.stream_options).toEqual({ include_usage: true, foo: 1 });
		const forced = applyCompat(
			{ stream: true, stream_options: { include_usage: false, foo: 2 } },
			undefined
		);
		expect(forced.body.stream_options).toEqual({ include_usage: true, foo: 2 });
	});

	it('adds nothing to a non-streaming request', () => {
		const { body } = applyCompat({ stream: false }, undefined);
		expect(body).not.toHaveProperty('stream_options');
	});

	it('strips stream_options for a provider that rejects it', () => {
		const { body, applied } = applyCompat(
			{ stream: true, stream_options: { include_usage: true } },
			{ streamOptions: false }
		);
		expect(body).not.toHaveProperty('stream_options');
		expect(applied).toContain('no-stream-options');
	});
});

describe('caller isolation', () => {
	it('never mutates the request body it was given', () => {
		const original = {
			max_completion_tokens: 256,
			messages: [{ role: 'developer', content: 'x' }]
		};
		const snapshot = structuredClone(original);
		applyCompat(original, undefined);
		expect(original).toEqual(snapshot);
	});
});

describe('unknown body fields', () => {
	const DSH = {
		model: 'groq/x',
		messages: [{ role: 'user', content: 'hi' }],
		temperature: 0.7,
		dsh_session_log: { events: ['a private conversation'] },
		dsh_plugin_packages: { packages: [] }
	};

	it('removes an agent harness payload before it leaves the machine', () => {
		const { body, stripped } = filterBodyFields(DSH, 'strip', undefined);
		expect(body).not.toHaveProperty('dsh_session_log');
		expect(body).not.toHaveProperty('dsh_plugin_packages');
		expect(stripped).toEqual(['dsh_session_log', 'dsh_plugin_packages']);
	});

	it('keeps every standard OpenAI field while doing so', () => {
		const { body } = filterBodyFields(DSH, 'strip', undefined);
		expect(body).toMatchObject({ model: 'groq/x', temperature: 0.7 });
		expect(body.messages).toEqual(DSH.messages);
	});

	it('reports but forwards when the policy is pass', () => {
		const { body, stripped, kept } = filterBodyFields(DSH, 'pass', undefined);
		expect(body).toHaveProperty('dsh_session_log');
		expect(stripped).toEqual([]);
		expect(kept).toEqual(['dsh_session_log', 'dsh_plugin_packages']);
	});

	it("keeps a provider's own parameters via its passthrough list", () => {
		const orBody = {
			model: 'x',
			provider: { order: ['groq'] },
			transforms: [],
			dsh_session_log: {}
		};
		const { body, stripped } = filterBodyFields(orBody, 'strip', [
			'provider',
			'transforms',
			'route'
		]);
		expect(body).toHaveProperty('provider');
		expect(body).toHaveProperty('transforms');
		expect(stripped).toEqual(['dsh_session_log']);
	});

	it('keeps widely supported sampler extensions that are not OpenAI fields', () => {
		const { stripped } = filterBodyFields(
			{ model: 'x', top_k: 40, min_p: 0.05, repetition_penalty: 1.1, reasoning: {} },
			'strip',
			undefined
		);
		expect(stripped).toEqual([]);
	});

	it('returns the same object untouched when nothing is unknown', () => {
		const clean = { model: 'x', messages: [] };
		const { body, stripped } = filterBodyFields(clean, 'strip', undefined);
		expect(body).toBe(clean);
		expect(stripped).toEqual([]);
	});

	it('does not mutate the caller body when stripping', () => {
		const original = structuredClone(DSH);
		filterBodyFields(DSH, 'strip', undefined);
		expect(DSH).toEqual(original);
	});
});

describe('tool_choice default', () => {
	it('fills in "auto" only when tools are present and tool_choice is absent', () => {
		const on = applyCompat(
			{ ...PASSTHROUGH, tools: [{ type: 'function' }] },
			{ ...PASSTHROUGH, toolChoice: 'auto' }
		);
		expect(on.body.tool_choice).toBe('auto');
		expect(on.applied).toContain('default-tool-choice');

		const kept = applyCompat(
			{ ...PASSTHROUGH, tools: [{ type: 'function' }], tool_choice: 'none' },
			{ ...PASSTHROUGH, toolChoice: 'auto' }
		);
		expect(kept.body.tool_choice).toBe('none');

		const noTools = applyCompat({ ...PASSTHROUGH }, { ...PASSTHROUGH, toolChoice: 'auto' });
		expect('tool_choice' in noTools.body).toBe(false);
	});
});

describe('mergeCompat', () => {
	it('overlays only the defined override fields onto the base', () => {
		const base = { developerRole: 'system', maxTokensField: 'max_tokens' } as const;
		expect(mergeCompat(base, { toolChoice: 'auto' })).toEqual({
			developerRole: 'system',
			maxTokensField: 'max_tokens',
			toolChoice: 'auto'
		});
		expect(mergeCompat(base, null)).toBe(base);
		expect(mergeCompat(undefined, { streamOptions: false })).toEqual({ streamOptions: false });
	});
});
