import { eq } from 'drizzle-orm';
import { db } from './db/client';
import { settings } from './db/schema';

export const SETTING_KEYS = {
	adminPasswordHash: 'admin_password_hash',
	syncCron: 'sync_cron',
	bodyFieldPolicy: 'body_field_policy',
	logRetentionDays: 'log_retention_days'
} as const;

export const DEFAULT_LOG_RETENTION_DAYS = 30;

export function logRetentionDays(): number {
	const raw = getSetting(SETTING_KEYS.logRetentionDays);
	if (raw === null) {
		return DEFAULT_LOG_RETENTION_DAYS;
	}
	const n = Number(raw);
	return Number.isInteger(n) && n >= 0 ? n : DEFAULT_LOG_RETENTION_DAYS;
}

export function getSetting(key: string): string | null {
	const row = db.select().from(settings).where(eq(settings.key, key)).get();
	return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
	db.insert(settings)
		.values({ key, value })
		.onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
		.run();
}

export function deleteSetting(key: string): void {
	db.delete(settings).where(eq(settings.key, key)).run();
}
