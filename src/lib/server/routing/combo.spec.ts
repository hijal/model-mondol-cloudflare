import { beforeEach, describe, expect, it } from 'vitest';
import type { VirtualKeyContext } from '../auth/virtual-keys';
import { db, getTestSqlite } from '../db/client';
import { combos, comboTargets, connections, models, providers } from '../db/schema';
import { encryptSecret } from '../crypto';
import { isComboRef, resolveCombo } from './combo';

const OPEN_KEY: VirtualKeyContext = {
	id: null,
	name: 't',
	allowedProviders: null,
	allowedModels: null,
	allowedCombos: null,
	internal: true,
	limits: {
		rpm: null,
		tpm: null
	}
};

beforeEach(() => {
	const sqlite = getTestSqlite();
	sqlite.pragma('foreign_keys = OFF');
	for (const t of ['connections', 'combo_targets', 'combos', 'models', 'providers']) {
		sqlite.exec(`DELETE FROM ${t}`);
	}
	sqlite.pragma('foreign_keys = ON');
});

function seed() {
	const enc = encryptSecret('k');
	const key = {
		keyCiphertext: enc.ciphertext,
		keyIv: enc.iv,
		keyAuthTag: enc.authTag,
		keyLast4: 'k'
	};
	const groq = db
		.insert(providers)
		.values({ slug: 'groq', name: 'Groq', baseUrl: 'https://groq.test', status: 'valid' })
		.returning()
		.get();
	const cerebras = db
		.insert(providers)
		.values({
			slug: 'cerebras',
			name: 'Cerebras',
			baseUrl: 'https://cerebras.test',
			status: 'valid'
		})
		.returning()
		.get();
	db.insert(connections)
		.values([
			{ providerId: groq.id, ...key },
			{ providerId: cerebras.id, ...key }
		])
		.run();
	db.insert(models)
		.values([
			{ providerId: groq.id, modelId: 'a', displayName: 'a', health: 'dead' },
			{ providerId: groq.id, modelId: 'b', displayName: 'b', health: 'alive' }
		])
		.run();
	const combo = db.insert(combos).values({ name: 'chain' }).returning().get();
	db.insert(comboTargets)
		.values([
			{ comboId: combo.id, providerSlug: 'groq', modelId: 'a', position: 0 },
			{ comboId: combo.id, providerSlug: 'groq', modelId: 'b', position: 1 },
			{ comboId: combo.id, providerSlug: 'cohere', modelId: 'x', position: 2 }
		])
		.run();
	return combo;
}

describe('resolveCombo', () => {
	it('drops dead and not-connected targets, keeps priority order', () => {
		seed();
		const plan = resolveCombo('combo/chain', OPEN_KEY);
		expect(plan.targets.map((t) => t.ref)).toEqual(['groq/b']);
		expect(plan.strategy).toBe('priority');
		expect(plan.skipped).toEqual([
			{ ref: 'groq/a', reason: 'dead' },
			{ ref: 'cohere/x', reason: 'provider not connected' }
		]);
	});

	it('drops targets a scoped key is not allowed to use', () => {
		seed();
		expect(() =>
			resolveCombo('combo/chain', { ...OPEN_KEY, allowedProviders: ['cerebras'] })
		).toThrow(/no eligible target/);
		expect(() =>
			resolveCombo('combo/chain', { ...OPEN_KEY, allowedModels: ['groq/other'] })
		).toThrow(/no eligible target/);
		expect(
			resolveCombo('combo/chain', { ...OPEN_KEY, allowedModels: ['groq/b'] }).targets.map(
				(t) => t.ref
			)
		).toEqual(['groq/b']);
	});

	it('403s a combo a key is not allowed to use', () => {
		seed();
		expect(() => resolveCombo('combo/chain', { ...OPEN_KEY, allowedCombos: ['other'] })).toThrow(
			/not allowed to use combo/
		);
		expect(resolveCombo('combo/chain', { ...OPEN_KEY, allowedCombos: ['chain'] }).name).toBe(
			'chain'
		);
	});

	it('404s an undefined combo and 422s an empty one', () => {
		db.insert(combos).values({ name: 'empty' }).run();
		expect(() => resolveCombo('combo/ghost', OPEN_KEY)).toThrow(/not defined/);
		expect(() => resolveCombo('combo/empty', OPEN_KEY)).toThrow(/no targets/);
	});

	it('detects a combo reference', () => {
		expect(isComboRef('combo/x')).toBe(true);
		expect(isComboRef('groq/combo')).toBe(false);
	});
});
