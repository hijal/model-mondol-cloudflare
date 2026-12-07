import { SYNC_ON_START } from './env';
import { runMigrations } from './db/migrate';
import { boundStorage, internalGet, internalSet } from './db/client';
import { currentSyncCron, runScheduledSync, scheduleNextRun } from './scheduler';
import { nextCronTime, validateCron } from './cron';

function isStartupSyncDue(last: number): boolean {
	if (!SYNC_ON_START) {
		return false;
	}
	if (!last) {
		return true;
	}
	const expr = currentSyncCron();
	if (!validateCron(expr)) {
		return false;
	}
	const due = nextCronTime(expr, new Date(last));
	return due !== null && due.getTime() <= Date.now();
}

async function doInit(): Promise<void> {
	await runMigrations();

	const storage = boundStorage();
	const last = Number(internalGet('last_sync_at') ?? 0);
	if (isStartupSyncDue(last) && storage?.setAlarm) {
		await storage.setAlarm(Date.now() + 2000);
	} else {
		await scheduleNextRun();
	}
}

export function initServer(): Promise<void> {
	globalThis.__gatewayInit ??= doInit().catch((err) => {
		globalThis.__gatewayInit = undefined;
		console.error('[init] failed:', err);
		throw err;
	});
	return globalThis.__gatewayInit;
}

export async function handleAlarm(): Promise<void> {
	await initServer();
	internalSet('last_sync_at', String(Date.now()));
	await runScheduledSync();
	await scheduleNextRun();
}
