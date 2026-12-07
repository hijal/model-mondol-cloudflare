import { internalSet } from './db/client';
import { listProviders } from './providers/service';
import { applyImportScope, discoverProvider, type DiscoverResult } from './models/discover';
import { pruneExpiredSessions } from './auth/session';
import { pruneRequestLogs } from './logs/service';
import { logRetentionDays } from './settings';

export interface SyncReport {
	startedAt: string;
	finishedAt: string;
	providers: DiscoverResult[];
}

let running: Promise<SyncReport> | null = null;

export function runSync(): Promise<SyncReport> {
	if (running) {
		return running;
	}
	running = doSync().finally(() => {
		running = null;
	});
	return running;
}

export function isSyncing(): boolean {
	return running !== null;
}

async function doSync(): Promise<SyncReport> {
	const startedAt = new Date().toISOString();

	const results: DiscoverResult[] = [];
	for (const provider of listProviders()) {
		try {
			results.push(await discoverProvider(provider));
		} catch (err) {
			results.push({
				provider: provider.slug,
				discovered: 0,
				added: 0,
				missing: 0,
				free: 0,
				tracked: 0,
				error: (err as Error).message
			});
		}
	}

	for (const provider of listProviders()) {
		applyImportScope(provider.id, provider.importScope);
	}
	pruneExpiredSessions();
	pruneRequestLogs(logRetentionDays());
	internalSet('last_sync_at', String(Date.now()));

	return {
		startedAt,
		finishedAt: new Date().toISOString(),
		providers: results
	};
}
