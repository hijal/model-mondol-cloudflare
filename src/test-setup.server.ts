import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { bindStorage, setTestSqlite } from '$lib/server/db/client';
import { openTestDatabase, storageFromSqlite } from '$lib/server/db/test-storage';
import { DATABASE_PATH } from '$lib/server/env';

if (!/\.vitest/.test(DATABASE_PATH)) {
	throw new Error(`Refusing to run tests against "${DATABASE_PATH}".`);
}

const conn = openTestDatabase(DATABASE_PATH);
migrate(drizzle(conn), { migrationsFolder: resolve(process.cwd(), 'drizzle') });
setTestSqlite(conn);
bindStorage(storageFromSqlite(conn));
