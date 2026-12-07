import { boundStorage, type StorageLike } from './client';
import { decryptSecret } from '../crypto';

const FORMAT = 'model-mondol-backup';

interface BackupFile {
	format: typeof FORMAT;
	version: 1;
	schema: string;
	exportedAt: string;
	tables: Record<string, { columns: string[]; rows: unknown[][] }>;
}

function storage(): StorageLike {
	const s = boundStorage();
	if (!s) {
		throw new Error('Database storage is not bound.');
	}
	return s;
}

function appTables(s: StorageLike): string[] {
	return s.sql
		.exec(
			`SELECT name FROM sqlite_master
			 WHERE type = 'table'
			   AND name NOT LIKE 'sqlite_%'
			   AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'
			   AND name NOT LIKE '\\_gateway\\_%' ESCAPE '\\'
			   AND name NOT LIKE '\\_\\_%' ESCAPE '\\'
			   AND name != 'sessions'
			 ORDER BY name`
		)
		.toArray()
		.map((r) => String(r.name));
}

function migrationFingerprint(s: StorageLike): string {
	const table = s.sql
		.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
		.toArray()[0];
	if (!table) {
		return '';
	}
	const row = s.sql
		.exec('SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1')
		.toArray()[0];
	return row ? String(row.created_at) : '';
}

function encodeValue(v: unknown): unknown {
	if (v instanceof ArrayBuffer) {
		return { $b64: Buffer.from(v).toString('base64') };
	}
	if (ArrayBuffer.isView(v)) {
		return { $b64: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') };
	}
	return v;
}

function decodeValue(v: unknown): unknown {
	if (v && typeof v === 'object' && '$b64' in v) {
		const buf = Buffer.from(String((v as { $b64: string }).$b64), 'base64');
		return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
	}
	return v;
}

export async function exportDatabase(): Promise<Buffer> {
	const s = storage();
	const out: BackupFile = {
		format: FORMAT,
		version: 1,
		schema: migrationFingerprint(s),
		exportedAt: new Date().toISOString(),
		tables: {}
	};
	for (const t of appTables(s)) {
		const cursor = s.sql.exec(`SELECT * FROM "${t}"`);
		const columns = (cursor.columnNames as string[] | undefined) ?? [];
		const rows = cursor
			.raw()
			.toArray()
			.map((r) => r.map(encodeValue));
		out.tables[t] = { columns, rows };
	}
	return Buffer.from(JSON.stringify(out), 'utf8');
}

function dropOrphans(s: StorageLike): void {
	let violations: Record<string, unknown>[];
	try {
		violations = s.sql.exec('PRAGMA foreign_key_check').toArray();
	} catch (err) {
		console.error('[backup] foreign_key_check failed:', err);
		return;
	}
	for (const v of violations) {
		if (v.rowid === null || v.rowid === undefined) {
			continue;
		}
		s.sql.exec(`DELETE FROM "${String(v.table)}" WHERE rowid = ?`, v.rowid);
	}
}

export interface ImportResult {
	ok: boolean;
	error?: string;
	tables?: number;
}

function verifyEncryptedConnections(
	table: { columns?: unknown; rows?: unknown } | undefined
): string | null {
	if (!table || !Array.isArray(table.columns) || !Array.isArray(table.rows) || !table.rows.length) {
		return null;
	}
	const cols = table.columns as string[];
	const cIdx = cols.indexOf('key_ciphertext');
	const ivIdx = cols.indexOf('key_iv');
	const tagIdx = cols.indexOf('key_auth_tag');
	if (cIdx === -1 || ivIdx === -1 || tagIdx === -1) {
		return null;
	}
	for (const row of table.rows) {
		if (!Array.isArray(row)) {
			continue;
		}
		try {
			decryptSecret({
				ciphertext: String(row[cIdx] ?? ''),
				iv: String(row[ivIdx] ?? ''),
				authTag: String(row[tagIdx] ?? '')
			});
		} catch {
			return 'Backup provider keys cannot be decrypted with the current GATEWAY_ENCRYPTION_KEY.';
		}
	}
	return null;
}

export function importDatabase(bytes: Buffer): ImportResult {
	let parsed: BackupFile;
	try {
		parsed = JSON.parse(bytes.toString('utf8')) as BackupFile;
	} catch {
		return { ok: false, error: 'That file is not a model-mondol backup (expected JSON).' };
	}
	if (
		parsed?.format !== FORMAT ||
		!parsed.tables ||
		typeof parsed.tables !== 'object' ||
		Array.isArray(parsed.tables)
	) {
		return { ok: false, error: 'That file is not a model-mondol backup.' };
	}

	const s = storage();
	if (parsed.schema !== migrationFingerprint(s)) {
		return {
			ok: false,
			error: 'That backup was taken on a different schema version. Import a backup from this build.'
		};
	}

	const keyErr = verifyEncryptedConnections(parsed.tables.connections);
	if (keyErr) {
		return { ok: false, error: keyErr };
	}

	const live = new Set(appTables(s));
	const tables = Object.keys(parsed.tables).filter((t) => live.has(t));

	try {
		s.transactionSync(() => {
			s.sql.exec('PRAGMA defer_foreign_keys = ON');
			for (const t of live) {
				s.sql.exec(`DELETE FROM "${t}"`);
			}
			for (const t of tables) {
				const entry = parsed.tables[t];
				if (!entry || !Array.isArray(entry.columns) || !Array.isArray(entry.rows)) {
					throw new Error(`Invalid table entry for "${t}".`);
				}
				const { columns, rows } = entry;
				if (!columns.length) {
					continue;
				}
				const cols = columns.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(', ');
				const marks = columns.map(() => '?').join(', ');
				const stmt = `INSERT INTO "${t}" (${cols}) VALUES (${marks})`;
				for (const row of rows) {
					if (!Array.isArray(row)) {
						throw new Error(`Invalid row in "${t}".`);
					}
					s.sql.exec(stmt, ...row.map(decodeValue));
				}
			}
			dropOrphans(s);
		});
		return { ok: true, tables: tables.length };
	} catch (err) {
		return { ok: false, error: `Import failed: ${(err as Error).message}` };
	}
}
