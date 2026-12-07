import { SYNC_CRON } from './env';
import { getSetting, SETTING_KEYS } from './settings';
import { runSync } from './sync';
import { nextCronTime, validateCron } from './cron';
import { boundStorage } from './db/client';

export function currentSyncCron(): string {
	return getSetting(SETTING_KEYS.syncCron) ?? SYNC_CRON;
}

export async function scheduleNextRun(): Promise<void> {
	const storage = boundStorage();
	if (!storage?.setAlarm) {
		return;
	}
	const expr = currentSyncCron();
	if (!validateCron(expr)) {
		console.error(`[scheduler] invalid cron expression "${expr}", scheduler not started`);
		await storage.deleteAlarm?.();
		return;
	}
	const next = nextCronTime(expr);
	if (!next) {
		console.error(`[scheduler] cron expression "${expr}" has no upcoming run`);
		await storage.deleteAlarm?.();
		return;
	}
	await storage.setAlarm(next.getTime());
}

export async function runScheduledSync(): Promise<void> {
	try {
		await runSync();
	} catch (err) {
		console.error('[scheduler] sync failed:', err);
	}
}

async function startScheduler(): Promise<void> {
	try {
		await scheduleNextRun();
	} catch (err) {
		console.error('[scheduler] failed to set alarm:', err);
	}
}

export async function restartScheduler(): Promise<void> {
	await startScheduler();
}
