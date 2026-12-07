import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import type { SqlCursorLike, StorageLike } from './client';

function toBinding(v: unknown): unknown {
	if (v instanceof ArrayBuffer) {
		return Buffer.from(v);
	}
	if (typeof v === 'boolean') {
		return v ? 1 : 0;
	}
	return v;
}

function cursorFrom(columns: string[], raw: unknown[][]): SqlCursorLike {
	const rows = raw.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i]])));
	let pos = 0;
	return {
		toArray: () => rows.slice(pos),
		raw: () => ({ toArray: () => raw.slice(pos) }),
		next: () => (pos < rows.length ? { done: false, value: rows[pos++] } : { done: true }),
		columnNames: columns
	};
}

export function openTestDatabase(path: string): Database.Database {
	const full = resolve(path);
	const dir = dirname(full);
	if (!existsSync(dir)) {
		mkdirSync(dir, { recursive: true });
	}
	const conn = new Database(full);
	conn.pragma('journal_mode = WAL');
	conn.pragma('foreign_keys = ON');
	conn.pragma('busy_timeout = 5000');
	return conn;
}

export function storageFromSqlite(conn: Database.Database): StorageLike {
	return {
		sql: {
			exec(query, ...bindings) {
				const stmt = conn.prepare(query);
				const args = bindings.map(toBinding);
				if (stmt.reader) {
					const columns = stmt.columns().map((c) => c.name);
					return cursorFrom(columns, stmt.raw(true).all(...args) as unknown[][]);
				}
				stmt.run(...args);
				return cursorFrom([], []);
			}
		},
		transactionSync: (fn) => conn.transaction(fn)()
	};
}
