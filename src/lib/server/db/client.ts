import type BetterSqlite3 from 'better-sqlite3';
import { drizzle, type DrizzleSqliteDODatabase } from 'drizzle-orm/durable-sqlite';
import { fillPlaceholders } from 'drizzle-orm';
import { SQLiteDOPreparedQuery } from 'drizzle-orm/durable-sqlite/session';
import * as schema from './schema';

type PatchedQuery = {
	query: { sql: string; params: unknown[] };
	client: { sql: SqlLike };
};

Object.defineProperty(SQLiteDOPreparedQuery.prototype, 'run', {
	value(this: PatchedQuery, placeholderValues?: Record<string, unknown>) {
		const params = fillPlaceholders(this.query.params, placeholderValues ?? {});
		return this.client.sql.exec(this.query.sql, ...params);
	},
	configurable: true,
	writable: true
});

export interface SqlCursorLike {
	toArray(): Record<string, unknown>[];
	raw(): { toArray(): unknown[][] };
	next(): { done?: boolean; value?: Record<string, unknown> };
	[key: string]: unknown;
}

export interface SqlLike {
	exec(query: string, ...bindings: unknown[]): SqlCursorLike;
}

export interface StorageLike {
	sql: SqlLike;
	transactionSync<T>(fn: () => T): T;
	setAlarm?(scheduledTime: number | Date): Promise<void> | void;
	getAlarm?(): Promise<number | null> | number | null;
	deleteAlarm?(): Promise<void> | void;
}

type Db = DrizzleSqliteDODatabase<typeof schema>;

const WRITE = /^\s*(insert|update|delete|replace)\b/i;
const RETURNING = /\breturning\b/i;
const MAX_PARAMS = 100;

function countParams(text: string): number {
	let n = 0;
	let quote: string | null = null;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quote) {
			if (c === quote) {
				quote = null;
			}
		} else if (c === "'" || c === '"') {
			quote = c;
		} else if (c === '?') {
			n++;
		}
	}
	return n;
}

interface SplitInsert {
	head: string;
	headParams: number;
	groups: { text: string; params: number }[];
	tail: string;
}

function findValuesKeyword(query: string): { index: number; end: number } | null {
	let depth = 0;
	let quote: string | null = null;
	for (let i = 0; i < query.length; i++) {
		const c = query[i];
		if (quote) {
			if (c === quote) {
				quote = null;
			}
			continue;
		}
		if (c === "'" || c === '"' || c === '`') {
			quote = c;
			continue;
		}
		if (c === '(') {
			depth++;
		} else if (c === ')') {
			depth = Math.max(0, depth - 1);
		} else if (depth === 0) {
			const sub = query.slice(i);
			const m = /^values\b\s*/i.exec(sub);
			if (m && (i === 0 || !/\w/.test(query[i - 1]))) {
				return { index: i, end: i + m[0].length };
			}
		}
	}
	return null;
}

function splitInsert(query: string): SplitInsert | null {
	if (!/^\s*insert\b/i.test(query)) {
		return null;
	}
	const kw = findValuesKeyword(query);
	if (!kw) {
		return null;
	}
	const head = query.slice(0, kw.end);
	const groups: { text: string; params: number }[] = [];
	let i = kw.end;
	while (i < query.length) {
		while (i < query.length && /[\s,]/.test(query[i])) {
			i++;
		}
		if (query[i] !== '(') {
			break;
		}
		let depth = 0;
		let quote: string | null = null;
		const start = i;
		for (; i < query.length; i++) {
			const c = query[i];
			if (quote) {
				if (c === quote) {
					quote = null;
				}
				continue;
			}
			if (c === "'" || c === '"') {
				quote = c;
			} else if (c === '(') {
				depth++;
			} else if (c === ')') {
				depth--;
				if (depth === 0) {
					i++;
					break;
				}
			}
		}
		const text = query.slice(start, i);
		groups.push({ text, params: countParams(text) });
	}
	if (groups.length < 2) {
		return null;
	}
	return { head, headParams: countParams(head), groups, tail: query.slice(i) };
}

function arrayCursor(
	rows: Record<string, unknown>[],
	rawRows: unknown[][],
	changes: number
): SqlCursorLike {
	let pos = 0;
	return {
		toArray: () => rows.slice(pos),
		raw: () => ({ toArray: () => rawRows.slice(pos) }),
		next: () => (pos < rows.length ? { done: false, value: rows[pos++] } : { done: true }),
		changes,
		rowsWritten: changes
	};
}

function lastChanges(storage: StorageLike): number {
	const row = storage.sql.exec('SELECT changes() AS n').toArray()[0];
	return Number(row?.n ?? 0);
}

function execChunkedInsert(
	storage: StorageLike,
	split: SplitInsert,
	bindings: unknown[]
): SqlCursorLike {
	const valueParams = split.groups.reduce((a, g) => a + g.params, 0);
	const tailParams = countParams(split.tail);
	if (split.headParams + valueParams + tailParams !== bindings.length) {
		throw new Error('Cannot split INSERT: placeholder count does not match bindings.');
	}
	const headBind = bindings.slice(0, split.headParams);
	const tailBind = bindings.slice(bindings.length - tailParams);
	const budget = MAX_PARAMS - split.headParams - tailParams;
	const returning = RETURNING.test(split.tail);
	const rows: Record<string, unknown>[] = [];
	const rawRows: unknown[][] = [];
	let changes = 0;

	storage.transactionSync(() => {
		let offset = split.headParams;
		let gi = 0;
		while (gi < split.groups.length) {
			const chunk: string[] = [];
			const chunkBind: unknown[] = [];
			let used = 0;
			while (gi < split.groups.length) {
				const g = split.groups[gi];
				if (chunk.length > 0 && used + g.params > budget) {
					break;
				}
				chunk.push(g.text);
				chunkBind.push(...bindings.slice(offset, offset + g.params));
				offset += g.params;
				used += g.params;
				gi++;
			}
			const cursor = storage.sql.exec(
				split.head + chunk.join(', ') + split.tail,
				...headBind,
				...chunkBind,
				...tailBind
			);
			if (returning) {
				const cols = Array.isArray(cursor.columnNames) ? (cursor.columnNames as string[]) : null;
				const batch = cursor.toArray();
				rows.push(...batch);
				rawRows.push(...batch.map((r) => (cols ? cols.map((c) => r[c]) : Object.values(r))));
			} else {
				changes += lastChanges(storage);
			}
		}
	});
	return arrayCursor(rows, rawRows, returning ? rows.length : changes);
}

function withChanges(storage: StorageLike): StorageLike {
	const sqlApi: SqlLike = {
		exec(query, ...bindings) {
			if (bindings.length > MAX_PARAMS) {
				const split = splitInsert(query);
				if (split) {
					return execChunkedInsert(storage, split, bindings);
				}
			}
			const cursor = storage.sql.exec(query, ...bindings);
			if (WRITE.test(query) && !RETURNING.test(query)) {
				Object.defineProperty(cursor, 'changes', {
					value: lastChanges(storage),
					configurable: true
				});
			}
			return cursor;
		}
	};
	return {
		sql: sqlApi,
		transactionSync: (fn) => storage.transactionSync(fn)
	};
}

export function bindStorage(storage: StorageLike): void {
	globalThis.__gatewayStorage = storage;
	globalThis.__gatewayDb = drizzle(withChanges(storage) as Parameters<typeof drizzle>[0], {
		schema
	});
}

export function boundStorage(): StorageLike | undefined {
	return globalThis.__gatewayStorage;
}

function currentDb(): Db {
	if (!globalThis.__gatewayDb && globalThis.__gatewayStorage) {
		globalThis.__gatewayDb = drizzle(
			withChanges(globalThis.__gatewayStorage) as Parameters<typeof drizzle>[0],
			{ schema }
		);
	}
	const d = globalThis.__gatewayDb;
	if (!d) {
		throw new Error('Database storage is not bound. Requests must run inside the Durable Object.');
	}
	return d;
}

export const db = new Proxy({} as Db, {
	get(_target, prop) {
		const d = currentDb();
		const value = Reflect.get(d, prop, d);
		return typeof value === 'function' ? value.bind(d) : value;
	}
});

function ensureInternalTable(storage: StorageLike): void {
	storage.sql.exec(
		'CREATE TABLE IF NOT EXISTS _gateway_secret (k TEXT PRIMARY KEY, v TEXT NOT NULL)'
	);
}

export function internalGet(key: string): string | null {
	const storage = boundStorage();
	if (!storage) {
		return null;
	}
	ensureInternalTable(storage);
	const row = storage.sql.exec('SELECT v FROM _gateway_secret WHERE k = ?', key).toArray()[0] as
		{ v?: string } | undefined;
	return row?.v ?? null;
}

export function internalSet(key: string, value: string): void {
	const storage = boundStorage();
	if (!storage) {
		return;
	}
	ensureInternalTable(storage);
	storage.sql.exec(
		'INSERT INTO _gateway_secret (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v',
		key,
		value
	);
}

let testSqlite: BetterSqlite3.Database | undefined;

export function setTestSqlite(conn: BetterSqlite3.Database): void {
	testSqlite = conn;
}

export function getTestSqlite(): BetterSqlite3.Database {
	if (!testSqlite) {
		throw new Error('Test SQLite database is not initialized.');
	}
	return testSqlite;
}

export { schema };
