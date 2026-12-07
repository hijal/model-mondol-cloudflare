import { beforeEach, describe, expect, it } from 'vitest';
import type { VirtualKeyContext } from '../auth/virtual-keys';
import { db, getTestSqlite } from '../db/client';
import { modelAliases, models, providers } from '../db/schema';
import { findModelEntry, listModelEntries, parseCapabilities } from './models-list';

function ctx(over: Partial<VirtualKeyContext> = {}): VirtualKeyContext {
	return {
		id: null,
		name: 't',
		allowedProviders: null,
		allowedModels: null,
		allowedCombos: null,
		internal: true,
		limits: {
			rpm: null,
			tpm: null
		},
		...over
	};
}

beforeEach(() => {
	const sqlite = getTestSqlite();
	sqlite.pragma('foreign_keys = OFF');
	for (const t of ['combo_targets', 'combos', 'model_aliases', 'models', 'providers']) {
		sqlite.exec(`DELETE FROM ${t}`);
	}
	sqlite.pragma('foreign_keys = ON');
});

function seed() {
	const g = db
		.insert(providers)
		.values({ slug: 'groq', name: 'Groq', baseUrl: 'https://groq.test', status: 'valid' })
		.returning()
		.get();
	const m = db
		.insert(providers)
		.values({ slug: 'mistral', name: 'Mistral', baseUrl: 'https://m.test', status: 'valid' })
		.returning()
		.get();
	db.insert(models)
		.values([
			{
				providerId: g.id,
				modelId: 'llama',
				displayName: 'l',
				health: 'alive',
				contextLength: 8192
			},
			{ providerId: m.id, modelId: 'small', displayName: 's', health: 'alive' }
		])
		.run();
	db.insert(modelAliases).values({ alias: 'fast', target: 'groq/llama' }).run();
}

describe('listModelEntries', () => {
	it('returns aliases and every tracked model, with no auto or pool refs', () => {
		seed();
		const ids = listModelEntries(ctx()).map((e) => e.id);
		expect(ids).not.toContain('auto');
		expect(ids.some((id) => id.startsWith('pool/'))).toBe(false);
		expect(ids).toContain('fast');
		expect(ids).toContain('groq/llama');
		expect(ids).toContain('mistral/small');
	});

	it('honours the key provider and model allow-lists including aliases', () => {
		seed();
		const ids = listModelEntries(ctx({ allowedProviders: ['groq'] })).map((e) => e.id);
		expect(ids).toContain('groq/llama');
		expect(ids).toContain('fast');
		expect(ids).not.toContain('mistral/small');

		const mistralIds = listModelEntries(ctx({ allowedProviders: ['mistral'] })).map((e) => e.id);
		expect(mistralIds).toContain('mistral/small');
		expect(mistralIds).not.toContain('fast');

		const modelScoped = listModelEntries(ctx({ allowedModels: ['mistral/small'] })).map(
			(e) => e.id
		);
		expect(modelScoped).not.toContain('fast');
	});
});

function seedFilterable() {
	const g = db
		.insert(providers)
		.values({ slug: 'groq', name: 'Groq', baseUrl: 'https://g.test', status: 'valid' })
		.returning()
		.get();
	const o = db
		.insert(providers)
		.values({ slug: 'openrouter', name: 'OR', baseUrl: 'https://o.test', status: 'valid' })
		.returning()
		.get();
	db.insert(models)
		.values([
			{
				providerId: g.id,
				modelId: 'vision-free',
				displayName: 'v',
				health: 'alive',
				isFree: true,
				capabilities: { vision: true, toolCall: true }
			},
			{
				providerId: g.id,
				modelId: 'text-paid',
				displayName: 't',
				health: 'alive',
				isFree: false,
				capabilities: { toolCall: true }
			},
			{
				providerId: o.id,
				modelId: 'embed-1',
				displayName: 'e',
				health: 'alive',
				isFree: true,
				modalities: { input: ['text'], output: ['embedding'] }
			}
		])
		.run();
}

describe('listModelEntries filters', () => {
	it('with no filter includes alias / combo refs plus every model', () => {
		seedFilterable();
		const ids = listModelEntries(ctx()).map((e) => e.id);
		expect(ids).toContain('groq/vision-free');
	});

	it('any filter narrows to models only', () => {
		seedFilterable();
		const ids = listModelEntries(ctx(), { free: true }).map((e) => e.id);
		expect(ids).not.toContain('auto');
		expect(ids).toEqual(expect.arrayContaining(['groq/vision-free', 'openrouter/embed-1']));
		expect(ids).not.toContain('groq/text-paid');
	});

	it('filters by capability (all requested must match)', () => {
		seedFilterable();
		expect(listModelEntries(ctx(), { capabilities: ['vision'] }).map((e) => e.id)).toEqual([
			'groq/vision-free'
		]);
		expect(
			listModelEntries(ctx(), { capabilities: ['toolCall'] })
				.map((e) => e.id)
				.sort()
		).toEqual(['groq/text-paid', 'groq/vision-free']);
		expect(listModelEntries(ctx(), { capabilities: ['vision', 'reasoning'] })).toHaveLength(0);
	});

	it('marks a moderation-shaped model and filters by it', () => {
		const p = db
			.insert(providers)
			.values({ slug: 'omni', name: 'Omni', baseUrl: 'https://o.test', status: 'valid' })
			.returning()
			.get();
		db.insert(models)
			.values([
				{ providerId: p.id, modelId: 'omni-moderation-latest', displayName: 'm', health: 'alive' },
				{ providerId: p.id, modelId: 'chat-1', displayName: 'c', health: 'alive' }
			])
			.run();
		expect(listModelEntries(ctx(), { object: 'moderation' }).map((e) => e.id)).toEqual([
			'omni/omni-moderation-latest'
		]);
	});

	it('filters by object type and provider', () => {
		seedFilterable();
		expect(listModelEntries(ctx(), { object: 'embedding' }).map((e) => e.id)).toEqual([
			'openrouter/embed-1'
		]);
		expect(listModelEntries(ctx(), { provider: 'groq' }).every((e) => e.owned_by === 'groq')).toBe(
			true
		);
	});
});

describe('parseCapabilities', () => {
	it('maps friendly names and drops unknowns and dupes', () => {
		expect(parseCapabilities('vision, tools, json, nope, tools')).toEqual([
			'vision',
			'toolCall',
			'jsonMode'
		]);
		expect(parseCapabilities(null)).toEqual([]);
	});
});

describe('findModelEntry', () => {
	it('resolves a slash-namespaced model id', () => {
		seed();
		const entry = findModelEntry(ctx(), 'groq/llama');
		expect(entry?.context_length).toBe(8192);
		expect(entry?.owned_by).toBe('groq');
	});

	it('is null for an unknown id or one the key cannot use', () => {
		seed();
		expect(findModelEntry(ctx(), 'groq/ghost')).toBeNull();
		expect(findModelEntry(ctx({ allowedProviders: ['groq'] }), 'mistral/small')).toBeNull();
	});
});
