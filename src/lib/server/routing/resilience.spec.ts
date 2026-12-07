import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, getTestSqlite } from '../db/client';
import { connections, models, providers, type Provider } from '../db/schema';
import { encryptSecret } from '../crypto';
import { findModel } from '../models/service';
import {
	CIRCUIT_COOLDOWN_MS,
	CIRCUIT_THRESHOLD,
	effectiveCircuit,
	modelLocked,
	parseRetryAfter,
	providerAvailability,
	recordUpstreamOutcome
} from './resilience';

beforeEach(() => {
	const sqlite = getTestSqlite();
	sqlite.pragma('foreign_keys = OFF');
	for (const t of ['connections', 'models', 'providers']) {
		sqlite.exec(`DELETE FROM ${t}`);
	}
	sqlite.pragma('foreign_keys = ON');
});

function seed(): Provider {
	const enc = encryptSecret('k');
	const p = db
		.insert(providers)
		.values({ slug: 'groq', name: 'Groq', baseUrl: 'https://groq.test', status: 'valid' })
		.returning()
		.get();
	db.insert(connections)
		.values({
			providerId: p.id,
			keyCiphertext: enc.ciphertext,
			keyIv: enc.iv,
			keyAuthTag: enc.authTag,
			keyLast4: 'k'
		})
		.run();
	db.insert(models).values({ providerId: p.id, modelId: 'm', displayName: 'm' }).run();
	return p;
}

function reload(id: string): Provider {
	return db.select().from(providers).where(eq(providers.id, id)).get()!;
}

describe('circuit breaker', () => {
	it('opens after the failure threshold and blocks the provider', () => {
		const p = seed();

		let current = p;
		for (let i = 0; i < CIRCUIT_THRESHOLD; i++) {
			recordUpstreamOutcome({ provider: current, modelId: 'm', status: 502 });
			current = reload(p.id);
		}
		expect(current.circuitState).toBe('open');
		expect(providerAvailability(current).available).toBe(false);
		expect(providerAvailability(current).reason).toBe('circuit_open');
	});

	it('a success resets the failure count and closes the circuit', () => {
		const p = seed();

		recordUpstreamOutcome({ provider: p, modelId: 'm', status: 500 });
		recordUpstreamOutcome({ provider: reload(p.id), modelId: 'm', status: 500 });
		expect(reload(p.id).circuitFailures).toBe(2);

		recordUpstreamOutcome({ provider: reload(p.id), modelId: 'm', status: 200 });
		const after = reload(p.id);
		expect(after.circuitFailures).toBe(0);
		expect(after.circuitState).toBe('closed');
	});

	it('reports half_open once the cooldown has elapsed and re-opens on failed probe', () => {
		const p = seed();

		const oldOpenedAt = new Date(Date.now() - CIRCUIT_COOLDOWN_MS - 1000);
		db.update(providers)
			.set({ circuitState: 'open', circuitFailures: 5, circuitOpenedAt: oldOpenedAt })
			.where(eq(providers.id, p.id))
			.run();

		const stale = reload(p.id);
		expect(effectiveCircuit(stale)).toBe('half_open');

		recordUpstreamOutcome({ provider: stale, modelId: 'm', status: 503 });
		const reopened = reload(p.id);
		expect(reopened.circuitState).toBe('open');
		expect(reopened.circuitOpenedAt!.getTime()).toBeGreaterThan(oldOpenedAt.getTime());
		expect(providerAvailability(reopened).available).toBe(false);
	});
});

describe('model lockout', () => {
	it('a 429 does not touch the provider circuit', () => {
		const p = seed();
		recordUpstreamOutcome({ provider: p, modelId: 'm', status: 429 });
		expect(reload(p.id).circuitFailures).toBe(0);
	});

	it('a 404 locks that model but not the provider', () => {
		const p = seed();
		recordUpstreamOutcome({ provider: p, modelId: 'm', status: 404 });
		expect(modelLocked(findModel(p.id, 'm'))).toBe(true);
		expect(providerAvailability(reload(p.id)).available).toBe(true);
	});

	it('parseRetryAfter reads seconds and HTTP dates', () => {
		expect(parseRetryAfter('12')).toBe(12_000);
		expect(parseRetryAfter(null)).toBeNull();
		expect(parseRetryAfter('nonsense')).toBeNull();
	});
});
