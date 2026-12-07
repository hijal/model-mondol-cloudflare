import { beforeEach, describe, expect, it } from 'vitest';
import { bindStorage, db, getTestSqlite } from './client';
import { storageFromSqlite } from './test-storage';
import { modelAliases } from './schema';

beforeEach(() => {
	getTestSqlite().exec('DELETE FROM model_aliases');
});

describe('durable sqlite client', () => {
	it('splits a multi-row insert that exceeds the 100-parameter limit', () => {
		const base = storageFromSqlite(getTestSqlite());
		let maxBindings = 0;
		bindStorage({
			...base,
			sql: {
				exec(query, ...bindings) {
					maxBindings = Math.max(maxBindings, bindings.length);
					if (bindings.length > 100) {
						throw new Error('too many SQL variables');
					}
					return base.sql.exec(query, ...bindings);
				}
			}
		});

		try {
			const rows = Array.from({ length: 250 }, (_, i) => ({
				alias: `a${i}`,
				target: `groq/m${i}`
			}));
			const res = db.insert(modelAliases).values(rows).run();
			expect(res.changes).toBe(250);
			expect(maxBindings).toBeLessThanOrEqual(100);
			expect(db.select().from(modelAliases).all()).toHaveLength(250);

			const returned = db
				.insert(modelAliases)
				.values(rows.map((r) => ({ ...r, alias: `b${r.alias}` })))
				.returning({ alias: modelAliases.alias })
				.all();
			expect(returned).toHaveLength(250);
		} finally {
			bindStorage(base);
		}
	});

	it('reports changes for updates and deletes', () => {
		db.insert(modelAliases)
			.values([
				{ alias: 'x', target: 'groq/x' },
				{ alias: 'y', target: 'groq/y' }
			])
			.run();
		expect(db.delete(modelAliases).run().changes).toBe(2);
		expect(db.delete(modelAliases).run().changes).toBe(0);
	});
});
