import { and, eq, inArray, ne } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import { models, providers, type ImportScope, type Provider } from '$lib/server/db/schema';
import { getProviderDef } from '$lib/server/providers/registry';
import { getProviderById, markProviderStatus } from '$lib/server/providers/service';
import {
	connectionApiKey,
	connectionAvailable,
	listConnections
} from '$lib/server/providers/connections';
import { fetchModels, UpstreamHttpError, type UpstreamModel } from '$lib/server/providers/upstream';
import { HTTP_STATUS } from '$lib/http-status';

const FREE_TOKEN_RE = /(?:^|[:/_-])free(?:$|[:/_-])/i;

export interface DiscoverResult {
	provider: string;
	discovered: number;
	added: number;
	missing: number;
	free: number;
	tracked: number;
	error?: string;
}

function differs(current: Record<string, unknown>, patch: Record<string, unknown>): boolean {
	for (const [k, v] of Object.entries(patch)) {
		const a = current[k];
		if (a instanceof Date || v instanceof Date) {
			continue;
		}
		if (JSON.stringify(a ?? null) !== JSON.stringify(v ?? null)) {
			return true;
		}
	}
	return false;
}

function excludedForScope(scope: ImportScope, isFree: boolean): boolean {
	if (scope === 'all') {
		return false;
	}
	if (scope === 'free') {
		return !isFree;
	}
	return true;
}

export function applyImportScope(providerId: string, scope: ImportScope): void {
	if (scope === 'selected') {
		return;
	}
	if (scope === 'all') {
		db.update(models)
			.set({ excluded: false })
			.where(and(eq(models.providerId, providerId), ne(models.excluded, false)))
			.run();
		return;
	}
	db.update(models)
		.set({ excluded: false })
		.where(
			and(eq(models.providerId, providerId), eq(models.isFree, true), ne(models.excluded, false))
		)
		.run();
	db.update(models)
		.set({ excluded: true })
		.where(
			and(eq(models.providerId, providerId), eq(models.isFree, false), ne(models.excluded, true))
		)
		.run();
}

export function providerModelCounts(providerId: string): {
	total: number;
	free: number;
	tracked: number;
} {
	const rows = db
		.select({ isFree: models.isFree, excluded: models.excluded })
		.from(models)
		.where(and(eq(models.providerId, providerId), eq(models.missing, false)))
		.all();
	return {
		total: rows.length,
		free: rows.filter((r) => r.isFree).length,
		tracked: rows.filter((r) => !r.excluded).length
	};
}

export async function discoverProvider(provider: Provider): Promise<DiscoverResult> {
	const def = getProviderDef(provider.slug);
	const empty = {
		provider: provider.slug,
		discovered: 0,
		added: 0,
		missing: 0,
		free: 0,
		tracked: 0
	};

	const activeConnections = listConnections(provider.id).filter((c) => c.isActive);
	if (activeConnections.length === 0) {
		return { ...empty, error: 'No active API key on this provider.' };
	}
	const orderedConnections = [
		...activeConnections.filter(connectionAvailable),
		...activeConnections.filter((c) => !connectionAvailable(c))
	];

	let upstream: UpstreamModel[] | null = null;
	let lastError: Error | null = null;
	let allAuthFailed = true;
	for (const connection of orderedConnections) {
		try {
			upstream = await fetchModels({
				baseUrl: provider.baseUrl,
				apiKey: connectionApiKey(connection),
				extraHeaders: def?.extraHeaders
			});
			break;
		} catch (err) {
			lastError = err as Error;
			if (!(
				err instanceof UpstreamHttpError &&
				(err.status === HTTP_STATUS.UNAUTHORIZED || err.status === HTTP_STATUS.FORBIDDEN)
			)) {
				allAuthFailed = false;
			}
		}
	}
	if (!upstream) {
		if (allAuthFailed) {
			markProviderStatus(provider.id, 'invalid');
		}
		return { ...empty, error: lastError?.message ?? 'Failed to fetch models.' };
	}

	const fresh = getProviderById(provider.id);
	if (!fresh) {
		return empty;
	}
	markProviderStatus(fresh.id, 'valid');

	const existing = db.select().from(models).where(eq(models.providerId, fresh.id)).all();
	const byId = new Map<string, Record<string, unknown>>(existing.map((m) => [m.modelId, m]));
	const now = new Date();
	let added = 0;

	const deduped = new Map<string, UpstreamModel>();
	for (const m of upstream) {
		deduped.set(m.id, m);
	}

	for (const m of deduped.values()) {
		const isFree = m.isFree ?? (def?.freeByDefault || FREE_TOKEN_RE.test(m.id));

		const patch = {
			displayName: m.displayName,
			contextLength: m.contextLength ?? null,
			maxOutput: m.maxOutput ?? null,
			modalities: m.modalities ?? null,
			capabilities: m.capabilities ?? null,
			isFree,
			missing: false,
			lastSyncedAt: now,
			updatedAt: now
		};

		const current = byId.get(m.id);
		if (current) {
			const updatePatch =
				current.health === 'dead'
					? { ...patch, health: 'untested' as const, lockedUntil: null }
					: patch;
			if (!differs(current, updatePatch)) {
				continue;
			}
			db.update(models)
				.set(updatePatch)
				.where(and(eq(models.providerId, fresh.id), eq(models.modelId, m.id)))
				.run();
			byId.set(m.id, { ...current, ...updatePatch });
		} else {
			const inserted = {
				providerId: fresh.id,
				modelId: m.id,
				health: 'untested' as const,
				excluded: excludedForScope(fresh.importScope, isFree),
				...patch
			};
			db.insert(models).values(inserted).run();
			byId.set(m.id, inserted);
			added++;
		}
	}

	applyImportScope(fresh.id, fresh.importScope);

	const upstreamIds = new Set(deduped.keys());
	let missing = 0;
	if (upstreamIds.size > 0) {
		const gone = existing.filter((m) => !upstreamIds.has(m.modelId) && !m.missing).map((m) => m.id);
		for (let i = 0; i < gone.length; i += 90) {
			missing += db
				.update(models)
				.set({ missing: true, updatedAt: now })
				.where(inArray(models.id, gone.slice(i, i + 90)))
				.run().changes;
		}
	}

	db.update(providers).set({ lastSyncedAt: now }).where(eq(providers.id, fresh.id)).run();

	const counts = providerModelCounts(fresh.id);
	return {
		provider: fresh.slug,
		discovered: deduped.size,
		added,
		missing,
		free: counts.free,
		tracked: counts.tracked
	};
}
