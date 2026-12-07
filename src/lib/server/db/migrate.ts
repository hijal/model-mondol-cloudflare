import { migrate } from 'drizzle-orm/durable-sqlite/migrator';
import journal from '../../../../drizzle/meta/_journal.json';
import { db } from './client';

const files = import.meta.glob('../../../../drizzle/*.sql', {
	query: '?raw',
	import: 'default',
	eager: true
}) as Record<string, string>;

function bundledMigrations(): Record<string, string> {
	const byTag = new Map<string, string>();
	for (const [path, sql] of Object.entries(files)) {
		const tag = path
			.split('/')
			.pop()!
			.replace(/\.sql$/, '');
		byTag.set(tag, sql);
	}
	const out: Record<string, string> = {};
	for (const entry of journal.entries) {
		const sql = byTag.get(entry.tag);
		if (!sql) {
			throw new Error(`Missing migration file for ${entry.tag}`);
		}
		out[`m${entry.idx.toString().padStart(4, '0')}`] = sql;
	}
	return out;
}

export async function runMigrations(): Promise<void> {
	await migrate(db, { journal, migrations: bundledMigrations() });
}
