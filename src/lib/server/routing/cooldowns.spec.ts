import { beforeEach, describe, expect, it } from 'vitest';
import { db, getTestSqlite } from '../db/client';
import { connections, models, providers } from '../db/schema';
import {
	activeCooldowns,
	clearConnectionCooldown,
	clearModelLock,
	resetProviderCircuit
} from './cooldowns';

const MIN = 60_000;

beforeEach(() => {
	const sqlite = getTestSqlite();
	sqlite.pragma('foreign_keys = OFF');
	for (const t of ['connections', 'models', 'providers']) {
		sqlite.exec(`DELETE FROM ${t}`);
	}
	sqlite.pragma('foreign_keys = ON');
});

function seed() {
	const p = db
		.insert(providers)
		.values({ slug: 'groq', name: 'Groq', baseUrl: 'x', circuitState: 'open', circuitFailures: 6 })
		.returning()
		.get();
	db.insert(models)
		.values([
			{
				providerId: p.id,
				modelId: 'locked-1',
				displayName: 'l',
				lockedUntil: new Date(Date.now() + 5 * MIN)
			},
			{
				providerId: p.id,
				modelId: 'stale-lock',
				displayName: 's',
				lockedUntil: new Date(Date.now() - MIN)
			}
		])
		.run();
	const c = db
		.insert(connections)
		.values({
			providerId: p.id,
			keyCiphertext: 'x',
			keyIv: 'x',
			keyAuthTag: 'x',
			keyLast4: 'ab12',
			rateLimitedUntil: new Date(Date.now() + 2 * MIN)
		})
		.returning()
		.get();
	return { providerSlug: 'groq', connectionId: c.id };
}

describe('activeCooldowns', () => {
	it('lists only current locks, open circuits and cooling keys', () => {
		seed();
		const c = activeCooldowns();
		expect(c.models.map((m) => m.ref)).toEqual(['groq/locked-1']);
		expect(c.providers.map((p) => p.slug)).toEqual(['groq']);
		expect(c.connections).toHaveLength(1);
	});

	it('clears each kind of cooldown', () => {
		const { connectionId } = seed();

		clearModelLock('groq/locked-1');
		resetProviderCircuit('groq');
		clearConnectionCooldown(connectionId);

		const c = activeCooldowns();
		expect(c.models).toHaveLength(0);
		expect(c.providers).toHaveLength(0);
		expect(c.connections).toHaveLength(0);
	});
});
