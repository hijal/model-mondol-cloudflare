import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, getTestSqlite } from '../db/client';
import { connections, providers } from '../db/schema';
import { encryptSecret } from '../crypto';
import {
	connectionAvailable,
	hasAvailableConnection,
	listConnections,
	pickConnection,
	recordConnectionOutcome,
	removeConnection,
	setConnectionActive
} from './connections';

beforeEach(() => {
	const sqlite = getTestSqlite();
	sqlite.pragma('foreign_keys = OFF');
	for (const t of ['connections', 'providers']) {
		sqlite.exec(`DELETE FROM ${t}`);
	}
	sqlite.pragma('foreign_keys = ON');
});

function seed(keyCount: number) {
	const p = db
		.insert(providers)
		.values({ slug: 'groq', name: 'Groq', baseUrl: 'https://groq.test', status: 'valid' })
		.returning()
		.get();
	for (let i = 0; i < keyCount; i++) {
		const enc = encryptSecret(`key-${i}`);
		db.insert(connections)
			.values({
				providerId: p.id,
				keyCiphertext: enc.ciphertext,
				keyIv: enc.iv,
				keyAuthTag: enc.authTag,
				keyLast4: `k${i}`
			})
			.run();
	}
	return p.id;
}

describe('pickConnection', () => {
	it('rotates through the active keys, least-recently-used first', () => {
		const providerId = seed(3);
		const picks = [
			pickConnection(providerId)!.keyLast4,
			pickConnection(providerId)!.keyLast4,
			pickConnection(providerId)!.keyLast4,
			pickConnection(providerId)!.keyLast4
		];
		expect(new Set(picks.slice(0, 3)).size).toBe(3);
		expect(picks[3]).toBe(picks[0]);
	});

	it('returns null when every key is disabled or cooling', () => {
		const providerId = seed(2);
		db.update(connections).set({ isActive: false }).run();
		expect(pickConnection(providerId)).toBeNull();
		expect(hasAvailableConnection(providerId)).toBe(false);
	});
});

describe('recordConnectionOutcome', () => {
	it('a 429 cools the key for the retry window', () => {
		const providerId = seed(1);
		const c = pickConnection(providerId)!;
		recordConnectionOutcome(c.id, 429, 30_000);

		const after = db.select().from(connections).where(eq(connections.id, c.id)).get()!;
		expect(after.rateLimitedUntil!.getTime()).toBeGreaterThan(Date.now());
		expect(connectionAvailable(after)).toBe(false);
	});

	it('disables a key after repeated auth failures and re-enabling clears the count', () => {
		const providerId = seed(1);
		const c = pickConnection(providerId)!;

		for (let i = 0; i < 3; i++) {
			recordConnectionOutcome(c.id, 401);
		}
		let row = db.select().from(connections).where(eq(connections.id, c.id)).get()!;
		expect(row.isActive).toBe(false);
		expect(row.authFailures).toBe(3);

		setConnectionActive(c.id, true);
		row = db.select().from(connections).where(eq(connections.id, c.id)).get()!;
		expect(row.isActive).toBe(true);
		expect(row.authFailures).toBe(0);
	});

	it('does not count content-policy 403s as auth failures, and clears cooldown on re-enable', () => {
		const providerId = seed(1);
		const c = pickConnection(providerId)!;

		const policyBody = JSON.stringify({
			error: { message: 'This model requires you to complete 18+ age confirmation.' }
		});
		for (let i = 0; i < 4; i++) {
			recordConnectionOutcome(c.id, 403, null, policyBody);
		}
		let row = db.select().from(connections).where(eq(connections.id, c.id)).get()!;
		expect(row.isActive).toBe(true);
		expect(row.authFailures).toBe(0);

		const authBody = JSON.stringify({ error: { message: 'Invalid API key provided.' } });
		for (let i = 0; i < 3; i++) {
			recordConnectionOutcome(c.id, 403, null, authBody);
		}
		row = db.select().from(connections).where(eq(connections.id, c.id)).get()!;
		expect(row.isActive).toBe(false);
		expect(row.authFailures).toBe(3);

		recordConnectionOutcome(c.id, 200);
		row = db.select().from(connections).where(eq(connections.id, c.id)).get()!;
		expect(row.isActive).toBe(false);
		expect(row.authFailures).toBe(3);

		recordConnectionOutcome(c.id, 429, 0);
		row = db.select().from(connections).where(eq(connections.id, c.id)).get()!;
		expect(row.rateLimitedUntil!.getTime()).toBeGreaterThan(Date.now() + 10_000);

		setConnectionActive(c.id, true);
		row = db.select().from(connections).where(eq(connections.id, c.id)).get()!;
		expect(row.isActive).toBe(true);
		expect(row.authFailures).toBe(0);
		expect(row.rateLimitedUntil).toBeNull();
	});

	it('a 2xx clears a cooldown and the auth failure count', () => {
		const providerId = seed(1);
		const c = pickConnection(providerId)!;

		recordConnectionOutcome(c.id, 429, 30_000);
		recordConnectionOutcome(c.id, 401);
		recordConnectionOutcome(c.id, 200);
		const after = db.select().from(connections).where(eq(connections.id, c.id)).get()!;
		expect(after.rateLimitedUntil).toBeNull();
		expect(after.authFailures).toBe(0);
	});
});

describe('mutators reject an unknown connection id', () => {
	it('setConnectionActive / removeConnection return false for a missing id, true for a real one', () => {
		const providerId = seed(1);
		const real = listConnections(providerId)[0];

		expect(setConnectionActive('nope', false)).toBe(false);
		expect(removeConnection('nope')).toBe(false);
		expect(setConnectionActive(real.id, false)).toBe(true);
		expect(removeConnection(real.id)).toBe(true);
	});
});
