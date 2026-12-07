import { randomBytes } from 'node:crypto';
import { env } from '$env/dynamic/private';
import { boundStorage, internalGet, internalSet, type StorageLike } from './db/client';

function bool(value: string | undefined, fallback: boolean): boolean {
	if (value === undefined || value.trim() === '') {
		return fallback;
	}
	return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

export const DATABASE_PATH = env.DATABASE_PATH?.trim() || 'durable-object';

let cachedKey: Buffer | null = null;
let cachedStorage: StorageLike | undefined;

function storedKey(): Buffer {
	const existing = internalGet('encryption_key');
	if (existing) {
		const key = Buffer.from(existing, 'base64');
		if (key.length !== 32) {
			throw new Error(`Stored encryption key is corrupt: ${key.length} bytes.`);
		}
		return key;
	}
	if (!boundStorage()) {
		throw new Error('Durable Object storage is not bound; cannot load the encryption key.');
	}
	const key = randomBytes(32);
	internalSet('encryption_key', key.toString('base64'));
	console.warn(
		'[env] GATEWAY_ENCRYPTION_KEY is not set; generated one and stored it in Durable Object storage. ' +
			'Set it as a Worker secret for production.'
	);
	return key;
}

export function encryptionKey(): Buffer {
	const currentStorage = boundStorage();
	if (cachedKey && cachedStorage === currentStorage) {
		return cachedKey;
	}

	const fromEnv = env.GATEWAY_ENCRYPTION_KEY?.trim();
	if (fromEnv) {
		const key = Buffer.from(fromEnv, 'base64');
		if (key.length !== 32) {
			throw new Error(
				`GATEWAY_ENCRYPTION_KEY must decode to exactly 32 bytes (got ${key.length}). ` +
					`Generate one with:  openssl rand -base64 32`
			);
		}
		cachedKey = key;
		cachedStorage = currentStorage;
		return key;
	}

	cachedKey = storedKey();
	cachedStorage = currentStorage;
	return cachedKey;
}

export const ADMIN_PASSWORD = env.ADMIN_PASSWORD?.trim() || null;

export const SYNC_CRON = env.SYNC_CRON?.trim() || '0 * * * *';

export const SYNC_ON_START = bool(env.SYNC_ON_START, true);

export const ORIGIN = env.ORIGIN?.trim() || 'http://localhost:3000';

export const IS_HTTPS_ORIGIN = ORIGIN.startsWith('https://');

export const LOG_FORMAT: 'json' | 'text' =
	env.LOG_FORMAT?.trim().toLowerCase() === 'json' ? 'json' : 'text';

export const CORS_ORIGINS: string[] = (env.CORS_ORIGINS ?? '')
	.split(',')
	.map((s) => s.trim().replace(/\/$/, ''))
	.filter(Boolean);

export const REQUEST_TIMEOUT_MS: number = (() => {
	const n = Number(env.REQUEST_TIMEOUT_MS);
	return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
})();
