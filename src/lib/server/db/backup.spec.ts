import { beforeEach, describe, expect, it } from 'vitest';
import { db, getTestSqlite } from './client';
import { connections, modelAliases, providers, sessions } from './schema';
import { exportDatabase, importDatabase } from './backup';

beforeEach(() => {
	const sqlite = getTestSqlite();
	sqlite.pragma('foreign_keys = OFF');
	for (const t of [
		'request_logs',
		'connections',
		'combo_targets',
		'combos',
		'models',
		'providers',
		'model_aliases',
		'sessions'
	]) {
		sqlite.exec(`DELETE FROM ${t}`);
	}
	sqlite.pragma('foreign_keys = ON');
});

describe('database export / import', () => {
	it('round-trips the app tables through an exported buffer and excludes sessions', async () => {
		db.insert(modelAliases).values({ alias: 'snap', target: 'groq/x' }).run();
		db.insert(sessions)
			.values({ id: 'keep-me', expiresAt: new Date(Date.now() + 60_000) })
			.run();
		const snapshot = await exportDatabase();
		const parsed = JSON.parse(snapshot.toString('utf8'));
		expect(parsed.format).toBe('model-mondol-backup');
		expect(parsed.tables.sessions).toBeUndefined();

		db.delete(modelAliases).run();
		db.insert(modelAliases).values({ alias: 'later', target: 'groq/y' }).run();

		const result = importDatabase(snapshot);
		expect(result.error).toBeUndefined();
		expect(result.ok).toBe(true);
		expect(result.tables ?? 0).toBeGreaterThan(5);

		const rows = db.select().from(modelAliases).all();
		expect(rows.map((r) => r.alias)).toEqual(['snap']);
		expect(
			db
				.select()
				.from(sessions)
				.all()
				.map((s) => s.id)
		).toEqual(['keep-me']);
	});

	it('rejects a file that is not a backup or has null tables', () => {
		expect(importDatabase(Buffer.from('not a database at all, just text'.repeat(10))).ok).toBe(
			false
		);
		expect(
			importDatabase(
				Buffer.from(JSON.stringify({ format: 'model-mondol-backup', version: 1, tables: null }))
			).ok
		).toBe(false);
	});

	it('rejects backups whose connections cannot be decrypted with the active key', async () => {
		const p = db
			.insert(providers)
			.values({ slug: 'groq', name: 'Groq', baseUrl: 'https://groq.test', status: 'valid' })
			.returning()
			.get();
		db.insert(connections)
			.values({
				providerId: p.id,
				keyCiphertext: 'bad-cipher',
				keyIv: 'bad-iv',
				keyAuthTag: 'bad-tag',
				keyLast4: '1234'
			})
			.run();

		const snapshot = await exportDatabase();
		const result = importDatabase(snapshot);
		expect(result.ok).toBe(false);
		expect(result.error).toMatch(/GATEWAY_ENCRYPTION_KEY/);
	});
});
